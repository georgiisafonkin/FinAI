import re
from dataclasses import replace
from typing import Literal, TypedDict
from uuid import UUID

from langgraph.graph import END, START, StateGraph
from langsmith import tracing_context

from src.apps.rag import prompts
from src.apps.rag.graph.evidence import encode, passages, references, select_evidence
from src.apps.rag.graph.grounding import (
    abstain,
    exhaustive,
    language,
    merge_correction,
    needs_context,
    validate,
)
from src.apps.rag.graph.interim import interim_claims
from src.apps.rag.schemas import Answer, Claim, Grounded, HistoryEntry, Rewrite, answer_schema
from src.apps.retrieval.schemas import Evidence
from src.apps.retrieval.services import Retrieval
from src.core.logging import event, stage
from src.shared.errors import ProviderError
from src.shared.providers import Generation, Generator

HISTORY_NUMBER = re.compile(
    r"(?P<period>\b(?:19|20)\d{2}\b|\b(?:q[1-4]|[1-4]q)(?:\d{2}|\d{4})?\b|"
    r"\b[1-4](?:-й|-го)?(?=\s*кв(?:артал\w*)?\b)|\b(?:3|6|9|12)(?=\s+мес))"
    r"|\d+(?:[.,]\d+)*",
    re.I,
)


class State(TypedDict, total=False):
    workspace: UUID
    question: str
    history: list[HistoryEntry]
    query: str
    vector: list[float]
    retry: Literal["evidence", "citations", "figures"]
    hits: list[Evidence]
    new_evidence: bool
    evidence: list[Evidence]
    response: Generation[Grounded]
    accepted: tuple[Claim, ...]
    attempts: int
    result: Answer


def combined(first: int | None, second: int | None) -> int | None:
    return first + second if first is not None and second is not None else None


class RagService:
    def __init__(self, retrieval: Retrieval, generator: Generator, budget: int) -> None:
        self.retrieval = retrieval
        self.generator = generator
        self.budget = budget
        builder = StateGraph(State)
        builder.add_node("resolve", self.resolve)
        builder.add_node("embed", self.embed)
        builder.add_node("search", self.search)
        builder.add_node("select", self.select)
        builder.add_node("expand", self.expand)
        builder.add_node("generate", self.generate)
        builder.add_node("validate", self.validate_answer)
        builder.add_node("abstain", self.fallback)
        builder.add_conditional_edges(START, self.route, ["resolve", "abstain"])
        builder.add_conditional_edges(
            "resolve",
            lambda s: "abstain" if exhaustive(s["query"]) else "embed",
            ["embed", "abstain"],
        )
        builder.add_edge("embed", "search")
        builder.add_edge("search", "select")
        builder.add_conditional_edges(
            "select",
            lambda s: "generate" if s["evidence"] else "abstain" if s["hits"] else "expand",
            ["generate", "abstain", "expand"],
        )
        builder.add_conditional_edges(
            "generate",
            lambda s: (
                "expand" if not s["response"].value.claims and not s.get("retry") else "validate"
            ),
            ["expand", "validate"],
        )
        builder.add_conditional_edges(
            "expand",
            lambda s: (
                "generate" if s["new_evidence"] else "validate" if "response" in s else "abstain"
            ),
            ["generate", "validate", "abstain"],
        )
        builder.add_conditional_edges(
            "validate", lambda s: END if "result" in s else "generate", [END, "generate"]
        )
        builder.add_edge("abstain", END)
        self.graph = builder.compile()

    async def answer(self, workspace: UUID, question: str, history: list[HistoryEntry]) -> Answer:
        # Do not export questions, history or evidence via ambient LangChain tracing.
        with tracing_context(enabled=False):
            state = await self.graph.ainvoke(
                State(workspace=workspace, question=question, history=history)
            )
        result: Answer = state["result"]
        return result

    async def route(self, state: State) -> str:
        if exhaustive(state["question"]) or not await self.retrieval.available(state["workspace"]):
            return "abstain"
        return "resolve"

    async def resolve(self, state: State) -> State:
        question = state["question"]
        if not state["history"] or not needs_context(question):
            event("rag.resolve.skipped")
            return State(query=question)
        # Historical figures must never become premises in a new answer.
        history = [
            {
                "role": entry.role,
                "content": HISTORY_NUMBER.sub(
                    lambda m: m["period"] or "[число]",
                    entry.content[:2000],
                ),
            }
            for entry in state["history"]
        ]
        with stage("rag.resolve") as stats:
            rewrite = await self.generator.generate(
                prompts.RESOLVE, encode({"history": history, "question": question}), Rewrite
            )
            stats.update(input_tokens=rewrite.input_tokens, output_tokens=rewrite.output_tokens)
        return State(query=rewrite.value.query.strip() or question)

    async def embed(self, state: State) -> State:
        return State(vector=await self.retrieval.embed_query(state["query"]))

    async def search(self, state: State) -> State:
        hits = await self.retrieval.search(state["workspace"], state["vector"], state["query"])
        return State(hits=hits)

    async def select(self, state: State) -> State:
        return State(evidence=select_evidence(state["hits"], self.budget, []))

    async def expand(self, state: State) -> State:
        # Reuse the query vector, recheck readiness and never ask twice about the same evidence.
        event("rag.search.expanding", reason="unsupported" if state["hits"] else "no_matches")
        hits = await self.retrieval.search(
            state["workspace"], state["vector"], state["query"], expanded=True
        )
        evidence = select_evidence(hits, self.budget, state["evidence"])
        previous = {hit.chunk_id for hit in state["evidence"]}
        changed = any(hit.chunk_id not in previous for hit in evidence)
        if not changed:
            event("rag.generate.skipped", reason="no_new_evidence")
        return State(hits=hits, evidence=evidence, new_evidence=changed, retry="evidence")

    async def generate(self, state: State) -> State:
        data = {
            "question": state["question"],
            "language": language(state["question"]),
            "search_query": state["query"],
            "evidence": passages(state["evidence"]),
        }
        labels = tuple(references(state["evidence"]))
        retry = state.get("retry")
        instructions = prompts.ANSWER + "\n" + prompts.ALLOWED_IDS + ": " + encode(labels)
        if retry == "citations":
            instructions += "\n" + prompts.CORRECT_CITATIONS
        elif retry == "figures":
            instructions += "\n" + prompts.CORRECT_FIGURES
        previous = state.get("response")
        accepted = state.get("accepted", ())
        if previous and accepted:
            instructions += "\n" + prompts.REPAIR_PARTIAL
            data["accepted"] = [c.text for c in accepted]
            data["rejected"] = [c.text for c in previous.value.claims if c not in accepted]

        attempt = state.get("attempts", 0) + 1
        with stage("rag.generate", attempt=attempt, retry_reason=retry) as stats:
            try:
                response = await self.generator.generate(
                    instructions, encode(data), answer_schema(labels)
                )
            except ProviderError:
                if not previous or not accepted:
                    raise
                event("rag.correction.failed", reason="provider_error")
                return State(response=previous, attempts=attempt)
            stats.update(input_tokens=response.input_tokens, output_tokens=response.output_tokens)
            if previous:
                response = replace(
                    response,
                    value=merge_correction(previous.value, accepted, response.value)
                    if accepted
                    else response.value,
                    input_tokens=combined(previous.input_tokens, response.input_tokens),
                    output_tokens=combined(previous.output_tokens, response.output_tokens),
                )
            return State(response=response, attempts=attempt)

    async def validate_answer(self, state: State) -> State:
        response = state["response"]
        checked = validate(response.value, state["evidence"], state["question"], state["query"])
        reason = checked.reason
        event(
            "rag.citations.checked",
            sources=len(checked.answer.sources) if checked.answer else 0,
            rejected=checked.rejected,
            partial=checked.partial,
            reason=reason,
            citations=sum(len(claim.chunk_ids) for claim in response.value.claims),
            allowed=len(state["evidence"]),
        )
        # All recovery paths share one extra generation.
        if state["attempts"] == 1 and checked.rejected:
            if reason in {"unknown_chunk_id", "missing_chunk_ids"}:
                event("rag.citations.retrying", reason=reason)
                return State(retry="citations", accepted=checked.accepted)
            if reason in {"unsupported_figure", "unsupported_unit", "unsupported_scope"}:
                event("rag.citations.retrying", reason=reason)
                return State(retry="figures", accepted=checked.accepted)
        # A table can still supply an omitted period. Recheck the combined
        # answer against this generation's exact source IDs and units.
        extra = interim_claims(
            state["query"],
            state["evidence"],
            checked.accepted,
            russian=language(state["question"]) == "Russian",
        )
        if extra:
            completed = validate(
                Grounded(claims=[*checked.accepted, *extra], missing=response.value.missing),
                state["evidence"],
                state["question"],
                state["query"],
            )
            recovered = len(completed.accepted) - len(checked.accepted)
            event("rag.interim.checked", recovered=recovered, reason=completed.reason)
            if recovered:
                checked = completed
        if checked.answer is None:
            event("rag.abstained", reason=checked.reason)
        answer = checked.answer or abstain(state["question"])
        return State(
            result=replace(
                answer,
                model=response.model,
                input_tokens=response.input_tokens,
                output_tokens=response.output_tokens,
            )
        )

    async def fallback(self, state: State) -> State:
        if exhaustive(state["question"]) or exhaustive(state.get("query", "")):
            reason = "exhaustive_request"
        elif "query" not in state:
            reason = "no_ready_documents"
        else:
            reason = "no_matching_evidence" if not state["hits"] else "context_budget"
        event("rag.abstained", reason=reason)
        return State(result=abstain(state["question"]))
