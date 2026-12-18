import re
from dataclasses import dataclass
from uuid import UUID

from src.apps.rag.graph.evidence import references, table_headers
from src.apps.rag.graph.figures import UNITS, figures, supported_figures
from src.apps.rag.graph.financial import (
    METRIC,
    YEAR,
    coverage_gaps,
    normalize_period_numbers,
    periods,
    supported_scope,
)
from src.apps.rag.schemas import Answer, Citation, Claim, Gap, Grounded
from src.apps.retrieval.schemas import Evidence

FOLLOW_UP = re.compile(
    r"\b(it|its|that|those|they|them|their|this|these|same|previous|prior|earlier|next|instead|"
    r"last year|compare|change|each|more details|specific\w*|"
    r"его|её|ее|их|них|ним|ними|эт\w+|так\w+|том же|предыдущ\w+|прошл\w+|следующ\w+|"
    r"тогда|изменил\w*|сравни\w*|подробнее|конкретн\w*|указанн\w*|перечисленн\w*|кажд\w*)\b"
    r"|^(and|what about|how about|а|и|теперь)\b",
    re.I,
)
NAMED_SUBJECT = re.compile(
    r'[«"][\w -]+[»"]|(?<=\s)[А-ЯЁA-Z][а-яёa-z]{2,}\b|'
    r"(?i:\b(?:компани\w*|групп\w*|company|group)\s+\w{3,})"
)
TOTAL = re.compile(
    r"\b(sum|add up|total\w*|altogether|combined|spend|spent|aggregate\w*|сумм\w*|итого|всего|потрат\w*|общ\w*|слож\w*)\b",
    re.I,
)
COLLECTION = re.compile(
    r"\b(receipts|invoices|purchases|across|every|all files|all documents|all reports|чек(?:и|ов|ам|ами|ах)|квитанци(?:й|ям|ями|ях)|покуп(?:ок|кам|ки|ках)|все[мх] документ\w*|все[мх] файл\w*)\b",
    re.I,
)


def needs_context(question: str) -> bool:
    if FOLLOW_UP.search(question.strip()) or len(question.split()) <= 3:
        return True
    if re.search(r"\.pdf\b", question, re.I):
        return False
    # A year or quarter alone says nothing about the subject of a follow-up.
    return not (
        YEAR.search(question) and METRIC.search(question) and NAMED_SUBJECT.search(question)
    )


def language(question: str) -> str:
    first = re.search(
        r"\b(what|how|when|which|where|why|does|is|give|show|tell|was|can|"
        r"что|как\w*|сколько|где|когда|почему|есть|назови\w*|покажи\w*)\b",
        question,
        re.I,
    )
    sample = first.group() if first else question
    return "Russian" if re.search("[а-яё]", sample, re.I) else "English"


def abstain(question: str) -> Answer:
    if language(question) == "Russian":
        return Answer("В загруженных документах недостаточно данных для ответа на этот вопрос.", [])
    return Answer(
        "The uploaded documents do not contain enough evidence to answer this question.", []
    )


def exhaustive(question: str) -> bool:
    return bool(TOTAL.search(question) and COLLECTION.search(question))


GAP_MESSAGES: dict[Gap, tuple[str, str]] = {
    "period": ("Не все запрошенные периоды подтверждены.", "Some requested periods are missing."),
    "full_year": (
        "Нет подтверждённого итога за полный год.",
        "The full-year result is unconfirmed.",
    ),
    "metric": (
        "Не удалось подтвердить запрошенный показатель.",
        "The requested metric is unconfirmed.",
    ),
    "breakdown": (
        "Не хватает разбивки по отдельным продуктам или сегментам.",
        "The product or segment breakdown is incomplete.",
    ),
    "cause": (
        "Причины изменения раскрыты не полностью.",
        "The reasons for the change are only partly documented.",
    ),
    "comparison": (
        "Для сравнения не хватает сопоставимых показателей.",
        "Comparable figures are missing.",
    ),
    "other": ("Часть сведений не удалось подтвердить.", "Some details could not be verified."),
}


@dataclass(frozen=True)
class Validation:
    answer: Answer | None
    rejected: int
    reason: str | None
    partial: bool
    accepted: tuple[Claim, ...] = ()


def merge_correction(
    original: Grounded, accepted: tuple[Claim, ...], correction: Grounded
) -> Grounded:
    """Keep verified claims even if the second pass omits or repeats them."""

    def repeats(claim: Claim, prior: Claim) -> bool:
        if claim.text.strip() == prior.text.strip():
            return True
        amounts = set(figures(claim.text, mark_percent=True)) - set(YEAR.findall(claim.text))
        return (
            bool(amounts)
            and amounts <= set(figures(prior.text, mark_percent=True))
            and set(YEAR.findall(claim.text)) <= set(YEAR.findall(prior.text))
            and periods(claim.text) == periods(prior.text)
            and claim.entity.casefold() == prior.entity.casefold()
            and {m.lastgroup for m in METRIC.finditer(claim.text)}
            == {m.lastgroup for m in METRIC.finditer(prior.text)}
        )

    additions = [c for c in correction.claims if not any(repeats(c, p) for p in accepted)]
    if not additions:
        return original
    missing = list(dict.fromkeys(original.missing + correction.missing))
    if len(accepted) + len(additions) < len(original.claims):
        missing.append("other")
    return Grounded(claims=[*accepted, *additions], missing=missing)


def _with_headers(claim: Claim, cited: list[Evidence], evidence: list[Evidence]) -> list[Evidence]:
    """Linked headings can supply column metadata, never a missing amount."""
    original = "\n".join(chunk.text for chunk in cited)
    result = cited.copy()
    for row in cited:
        headers = table_headers(row, evidence)
        if not headers:
            continue
        heading = "\n".join(h.text for h in headers)
        if not periods(heading) or not YEAR.search(heading + "\n" + row.text):
            continue
        normalized = normalize_period_numbers(claim.text, heading + "\n" + original)
        if supported_figures(normalized, original + "\n" + "\n".join(YEAR.findall(heading))):
            result.extend(h for h in headers if h not in result)
    return result


def _check(claim: Claim, cited: list[Evidence]) -> str | None:
    if not claim.text.strip() or "\x00" in claim.text:
        return "invalid_answer"
    if re.search(r"\bsource_\d+\b", claim.text, re.I):
        return "inline_chunk_id"
    if not claim.chunk_ids:
        return "missing_chunk_ids"
    text = "\n".join(chunk.text for chunk in cited)
    if any(unit.search(claim.text) and not unit.search(text) for unit in UNITS):
        return "unsupported_unit"
    if not supported_figures(normalize_period_numbers(claim.text, text), text):
        return "unsupported_figure"
    if not supported_scope(claim, cited):
        return "unsupported_scope"
    return None


def validate(
    draft: Grounded, evidence: list[Evidence], question: str, query: str = ""
) -> Validation:
    """Keep only independently supported statements and their own citations."""
    by_id = references(evidence)
    accepted: dict[str, Claim] = {}
    rejected: list[str] = []
    groups: dict[UUID, set[int]] = {}
    names: dict[UUID, str] = {}
    for claim in draft.claims:
        if any(key not in by_id for key in claim.chunk_ids):
            rejected.append("unknown_chunk_id")
            continue
        cited = [by_id[key] for key in dict.fromkeys(claim.chunk_ids)]
        cited = _with_headers(claim, cited, evidence)
        if reason := _check(claim, cited):
            rejected.append(reason)
            continue
        accepted[claim.text.strip()] = claim
        for chunk in cited:
            names[chunk.document_id] = chunk.filename
            groups.setdefault(chunk.document_id, set()).update(
                range(chunk.page_start, chunk.page_end + 1)
            )
    if not accepted:
        return Validation(None, len(rejected), rejected[0] if rejected else "unsupported", False)

    statements = list(accepted)
    # A corrected quarter may arrive after the year-to-date summary.
    if "annual" in periods(query or question) and len(statements) > 1:
        order = ("q1", "q2", "q3", "q4", "half", "nine", "annual")
        headings = {text: periods(text) for text in statements}
        if all(p and p[0] in order for p in headings.values()):
            statements.sort(key=lambda text: order.index(headings[text][0]))
    content = "\n\n".join(statements)
    gaps = coverage_gaps(query or question, content) or list(dict.fromkeys(draft.missing))
    if rejected and not gaps:
        gaps.append("other")
    if gaps:
        russian = language(question) == "Russian"
        notice = (
            "Для более точного ответа не хватило данных."
            if russian
            else "There was not enough information for a more precise answer."
        )
        details = " ".join(GAP_MESSAGES[gap][0 if russian else 1] for gap in gaps)
        content += f"\n\n{notice} {details}"
    sources = [Citation(key, names[key], sorted(groups[key])) for key in sorted(groups)]
    return Validation(
        Answer(content, sources),
        len(rejected),
        rejected[0] if rejected else None,
        bool(gaps),
        tuple(accepted.values()),
    )
