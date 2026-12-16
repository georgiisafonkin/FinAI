import re
from uuid import UUID

from src.apps.rag.graph.evidence import references
from src.apps.rag.schemas import Answer, Citation, Grounded
from src.apps.retrieval.schemas import Evidence

FOLLOW_UP = re.compile(
    r"\b(it|its|that|those|they|their|this|these|same|previous|prior|earlier|next|instead|last year|compare|change|"
    r"его|её|ее|их|это\w*|том же|предыдущ\w+|прошл\w+|следующ\w+|тогда|также|изменил\w*|сравни\w*)\b"
    r"|^(and|what about|how about|а|и|теперь)\b",
    re.I,
)
TOTAL = re.compile(
    r"\b(sum|add up|total\w*|altogether|combined|spend|spent|aggregate\w*|сумм\w*|итого|всего|потрат\w*|общ\w*|слож\w*)\b",
    re.I,
)
COLLECTION = re.compile(
    r"\b(receipts|invoices|purchases|across|every|all files|all documents|all reports|чек(?:и|ов|ам|ами|ах)|квитанци(?:й|ям|ями|ях)|покуп(?:ок|кам|ки|ках)|все[мх] документ\w*|все[мх] файл\w*)\b",
    re.I,
)
NUMBER = re.compile(r"(?<!\d)[−-]?\d+(?:[.,]\d+)*")


UNITS = [
    re.compile(pattern, re.I)
    for pattern in (
        r"\b(?:RUB|RUR|rubles?|roubles?|руб\w*)\b|₽",
        r"\b(?:USD|dollars?|доллар\w*)\b|\$",
        r"\b(?:EUR|euros?|евро)\b|€",
        r"\b(?:thousands?|тыс|тысяч\w*)\b",
        r"\b(?:millions?|mln|млн|миллион\w*)\b",
        r"\b(?:billions?|bln|млрд|миллиард\w*)\b",
        r"\b(?:percent|процент\w*)\b|%",
    )
]


def needs_context(question: str) -> bool:
    return bool(FOLLOW_UP.search(question.strip()) or len(question.split()) <= 3)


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


def _figures(text: str) -> set[str]:
    return {number.replace("−", "-") for number in NUMBER.findall(text)}


def validate(draft: Grounded, evidence: list[Evidence]) -> tuple[list[Citation], str | None]:
    by_id = references(evidence)
    if not draft.supported:
        return [], "unsupported"
    if not draft.answer.strip() or "\x00" in draft.answer:
        return [], "invalid_answer"
    if not draft.chunk_ids:
        return [], "missing_chunk_ids"
    if any(key not in by_id for key in draft.chunk_ids):
        return [], "unknown_chunk_id"
    cited = [by_id[key] for key in dict.fromkeys(draft.chunk_ids)]
    text = "\n".join(chunk.text for chunk in cited)
    if re.search(r"\bsource_\d+\b", draft.answer, re.I):
        return [], "inline_chunk_id"
    if any(unit.search(draft.answer) and not unit.search(text) for unit in UNITS):
        return [], "unsupported_unit"
    if not _figures(draft.answer).issubset(_figures(text)):
        return [], "unsupported_figure"
    groups: dict[UUID, set[int]] = {}
    names: dict[UUID, str] = {}
    for chunk in cited:
        names[chunk.document_id] = chunk.filename
        groups.setdefault(chunk.document_id, set()).update(
            range(chunk.page_start, chunk.page_end + 1)
        )
    return [Citation(key, names[key], sorted(groups[key])) for key in sorted(groups)], None
