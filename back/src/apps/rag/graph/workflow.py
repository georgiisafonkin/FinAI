import json
import re
from dataclasses import replace
from typing import TypedDict
from uuid import UUID

from langgraph.graph import END, START, StateGraph
from langsmith import tracing_context

from src.apps.rag import prompts
from src.apps.rag.graph.grounding import abstain, exhaustive, language, needs_context, validate
from src.apps.rag.schemas import Answer, Grounded, HistoryEntry, Rewrite
from src.apps.retrieval.schemas import Evidence
from src.apps.retrieval.services import Retrieval
from src.core.logging import event, stage
from src.shared.providers import Generation, Generator


class State(TypedDict, total=False):
    workspace: UUID
    question: str
    history: list[HistoryEntry]
    query: str
    vector: list[float]
    hits: list[Evidence]
    evidence: list[Evidence]
    response: Generation[Grounded]
    result: Answer


def passage(chunk: Evidence) -> dict[str, str]:
    return {"chunk_id": str(chunk.chunk_id), "filename": chunk.filename, "text": chunk.text}


def encode(value: object) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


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
            "select", lambda s: "generate" if s["evidence"] else "abstain", ["generate", "abstain"]
        )
        builder.add_edge("generate", "validate")
        builder.add_edge("validate", END)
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
                "content": re.sub(
                    r"\b(?:19|20)\d{2}\b|\d[\d,.]*",
                    lambda m: (
                        m.group() if re.fullmatch(r"(?:19|20)\d{2}", m.group()) else "[number]"
                    ),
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
        return State(hits=await self.retrieval.search(state["workspace"], state["vector"]))

    async def select(self, state: State) -> State:
        # UTF-8 byte length is a conservative ceiling for text tokens, including JSON escaping.
        remaining = self.budget - 2
        evidence = []
        for hit in state["hits"]:
            cost = len(encode(passage(hit)).encode("utf-8")) + 1
            if cost <= remaining:
                evidence.append(hit)
                remaining -= cost
        event("rag.evidence.selected", matches=len(state["hits"]), passages=len(evidence))
        return State(evidence=evidence)

    async def generate(self, state: State) -> State:
        data = encode(
            {
                "question": state["question"],
                "language": language(state["question"]),
                "search_query": state["query"],
                "evidence": [passage(hit) for hit in state["evidence"]],
            }
        )
        with stage("rag.generate") as stats:
            response = await self.generator.generate(prompts.ANSWER, data, Grounded)
            stats.update(input_tokens=response.input_tokens, output_tokens=response.output_tokens)
            return State(response=response)

    async def validate_answer(self, state: State) -> State:
        response = state["response"]
        sources = validate(response.value, state["evidence"])
        event("rag.citations.checked", sources=len(sources))
        if not sources:
            event(
                "rag.abstained",
                reason="invalid_citations" if response.value.supported else "unsupported",
            )
        answer = (
            Answer(response.value.answer.strip(), sources)
            if sources
            else abstain(state["question"])
        )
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
