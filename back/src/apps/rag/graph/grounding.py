import re
from decimal import Decimal
from uuid import UUID

from src.apps.rag.graph.evidence import references
from src.apps.rag.schemas import Answer, Citation, Grounded
from src.apps.retrieval.schemas import Evidence

FOLLOW_UP = re.compile(
    r"\b(it|its|that|those|they|them|their|this|these|same|previous|prior|earlier|next|instead|"
    r"last year|compare|change|each|more details|specific\w*|"
    r"его|её|ее|их|них|ним|ними|эт\w+|так\w+|том же|предыдущ\w+|прошл\w+|следующ\w+|"
    r"тогда|изменил\w*|сравни\w*|подробнее|конкретн\w*|указанн\w*|перечисленн\w*|кажд\w*)\b"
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
# An ordinary space can separate two integer columns. Only join it before a decimal.
NUMBER = re.compile(
    r"(?<!\d)[−-]?"
    r"(?:\d{1,3}(?: \d{3})+(?=[.,]\d)|\d{1,3}(?:[\u00a0\u202f]\d{3}(?!\d))+|\d+)"
    r"(?:[.,]\d+)*"
)
AMOUNT = r"[−-]?\d{1,18}(?:[.,]\d{1,2})?"
DIFFERENCE = re.compile(
    rf"(?<![\d.,−-])(?<!\d )({AMOUNT}) +[−-] +({AMOUNT}) *= *({AMOUNT})(?!\d|[.,]\d)"
)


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
    # Even long questions can implicitly inherit the company or reporting period.
    explicit_scope = re.search(r"\b(?:19|20)\d{2}\b|\.pdf\b", question, re.I)
    return (
        not explicit_scope or bool(FOLLOW_UP.search(question.strip())) or len(question.split()) <= 3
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


def _figure(number: str) -> str:
    """Compare equivalent spellings without rounding or changing the scale."""
    number = "".join(number.split()).replace("−", "-")
    parts = re.split(r"[.,]", number)
    # Keep dates, compound numbers and ambiguous thousands separators literal.
    if len(parts) != 2 or len(parts[1]) == 3:
        return number
    fraction = parts[1].rstrip("0")
    return f"{parts[0]}.{fraction}" if fraction else parts[0]


def _figures(text: str) -> set[str]:
    return {_figure(number) for number in NUMBER.findall(text)}


def _supported_figures(answer: str, text: str) -> bool:
    reported = _figures(text)
    # Only an explicit, exact change may introduce a new value at the result position.
    start = 0
    for match in DIFFERENCE.finditer(answer):
        later, earlier, change = map(_figure, match.groups())
        if not {later, earlier} <= reported or Decimal(later) - Decimal(earlier) != Decimal(change):
            return False
        if not _figures(answer[start : match.start()]) <= reported:
            return False
        start = match.end()
    return _figures(answer[start:]) <= reported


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
    if not _supported_figures(draft.answer, text):
        return [], "unsupported_figure"
    groups: dict[UUID, set[int]] = {}
    names: dict[UUID, str] = {}
    for chunk in cited:
        names[chunk.document_id] = chunk.filename
        groups.setdefault(chunk.document_id, set()).update(
            range(chunk.page_start, chunk.page_end + 1)
        )
    return [Citation(key, names[key], sorted(groups[key])) for key in sorted(groups)], None
