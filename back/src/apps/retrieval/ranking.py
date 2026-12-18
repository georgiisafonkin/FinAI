import re
from collections import Counter, defaultdict
from uuid import UUID

from src.apps.retrieval.schemas import Evidence

# Keep identifiers such as EBITDA and Q4. Never pass user-supplied tsquery operators.
WORD = re.compile(r"[^\W_]+")
CYRILLIC = re.compile("[а-яё]")
YEAR = re.compile(r"\b(?:19|20)\d{2}\b")
FILLER = frozenset(
    "what which how much many show give tell report document please year "
    "какой какая какие какое каков какова каковы сколько покажи укажи назови "
    "документе отчете отчёте год году года годах".split()
)
GENERIC = re.compile(
    r"за|на|по|об|от|во|до|из|со|ли|of|in|to|on|is|it|at|by|an|or|"
    r"что|как|происход\w*|произош\w*|измен\w*|составил\w*|был\w*|расскаж\w*|привед\w*|"
    r"подробн\w*|анализ\w*|динамик\w*|компани\w*|групп\w*|квартал\w*|месяц\w*|"
    r"перв\w*|втор\w*|трет\w*|четв[её]рт\w*|период\w*|полугод\w*|прошл\w*|предыдущ\w*|"
    r"happened|change\w*|company|group|first|second|third|fourth|quarters?|months?|period|"
    r"the|was|were|for|and|[1-4]q|q[1-4]"
)

MAX_REPORTS = 4
SEGMENT_TABLE = r"^[ \t]*(?:(?:скорректированный (?:показатель )?|adjusted )?EBITDA|выручка|revenues?)[ \t]*:?[ \t]*\n[^\n]*[0-9]"


def statement_patterns(query: str) -> list[str]:
    """Find financial rows even when the question has no comparison keyword."""
    labels = []
    if re.search(r"\b(?:прибыл\w*|profits?|(?:net|operating) income|earnings)\b", query, re.I):
        if re.search(r"операционн\w+ прибыл|operating (?:income|profit)", query, re.I):
            labels.append(r"(?:операционная прибыль|operating (?:income|profit))")
        if re.search(
            r"скорректированн\w+ (?:чист\w+ )?прибыл|adjusted (?:net )?(?:income|profit|earnings)",
            query,
            re.I,
        ):
            labels.append(
                r"(?:скорректированная (?:чистая )?прибыль|adjusted (?:net )?(?:income|profit|earnings))"
            )
        if not labels or re.search(
            r"(?<!скорректированная )\bчистая прибыль|(?<!adjusted )\bnet (?:income|profit)",
            query,
            re.I,
        ):
            labels.append(r"(?:чистая прибыль|net (?:income|profit|earnings))")
    if re.search(r"\b(?:выручк\w*|revenues?|net sales)\b", query, re.I):
        labels.append(r"(?:выручка|revenues?|net sales)")
    if re.search(r"\bEBITDA\b", query, re.I):
        labels.append(r"(?:(?:скорректированный (?:показатель )?|adjusted )?EBITDA)")
    patterns = [
        rf"^[ \t]*{label}[ \t:/]+(?:\([^\n)]{{1,32}}\)[ \t]+)?[($€₽−+ –-]*\d" for label in labels
    ]
    # A segment table uses the business name as row label and the metric as
    # a separate heading. Fetch it alongside any consolidated results.
    if re.search(
        r"\b(?:сервис\w*|сегмент\w*|продукт\w*|направлени\w*|services?|segments?|products?)\b",
        query,
        re.I,
    ) and (labels or re.search(r"показател|квартал|metrics?|quarters?", query, re.I)):
        patterns.append(SEGMENT_TABLE)
    return patterns


def keywords(query: str, *, focused: bool = False) -> tuple[str, str]:
    terms = dict.fromkeys(
        token
        for token in WORD.findall(query.casefold())
        if 2 <= len(token) <= 64 and token not in FILLER
    )
    words = [token for token in terms if not token.isdecimal()]
    if focused:
        # A match below the cosine threshold needs an actual topic. A year,
        # quarter or request verb alone must never bring back arbitrary reports.
        words = [w for w in words if not GENERIC.fullmatch(w)]
    words = words[:16]
    # A year alone matches nearly every table. Use it for ranking within matches.
    return (
        " | ".join(word for word in words if CYRILLIC.search(word)),
        " | ".join(word for word in words if not CYRILLIC.search(word)),
    )


def rerank(
    semantic: list[Evidence],
    lexical: list[Evidence],
    query: str,
    limit: int,
    *,
    diversify: bool = False,
) -> list[Evidence]:
    """Fuse independent ranks without treating text rank as a cosine similarity."""
    candidates = {hit.chunk_id: hit for hit in semantic + lexical}
    scores: defaultdict[UUID, float] = defaultdict(float)
    years = set(YEAR.findall(query))
    for hits in (semantic, lexical):
        for rank, hit in enumerate(hits, 1):
            scores[hit.chunk_id] += 1 / (10 + rank)
    for hit in candidates.values():
        if years and years.issubset(YEAR.findall(hit.text)):
            scores[hit.chunk_id] *= 1.15

    ordered = sorted(candidates.values(), key=lambda h: (-scores[h.chunk_id], -h.score, h.chunk_id))
    # Preserve the best semantic match for cross-language queries and the best
    # lexical match for rare labels even when the two rankings barely overlap.
    if limit >= 2:
        ordered = semantic[:1] + lexical[:1] + ordered

    seen: set[tuple[UUID, int, str]] = set()
    pages: Counter[tuple[UUID, int]] = Counter()
    reports: dict[UUID, Evidence] = {}
    primary: list[Evidence] = []
    deferred: list[Evidence] = []
    for hit in ordered:
        page = (hit.document_id, hit.page_start)
        key = (*page, hit.text)
        if key in seen:
            continue
        seen.add(key)
        pages[page] += 1
        # Reserve one slot per qualifying report for statement comparisons.
        if diversify and len(reports) < MAX_REPORTS and hit.document_id not in reports:
            reports[hit.document_id] = hit
            continue
        # Let other pages compete before accepting a third hit from one page.
        (primary if pages[page] <= 2 else deferred).append(hit)
    return (list(reports.values()) + primary + deferred)[:limit]
