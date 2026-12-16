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


def keywords(query: str) -> tuple[str, str]:
    terms = dict.fromkeys(
        token
        for token in WORD.findall(query.casefold())
        if 2 <= len(token) <= 64 and token not in FILLER
    )
    words = [token for token in terms if not token.isdecimal()][:16]
    # A year alone matches nearly every table. Use it for ranking within matches.
    return (
        " | ".join(word for word in words if CYRILLIC.search(word)),
        " | ".join(word for word in words if not CYRILLIC.search(word)),
    )


def rerank(
    semantic: list[Evidence], lexical: list[Evidence], query: str, limit: int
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
    primary: list[Evidence] = []
    deferred: list[Evidence] = []
    for hit in ordered:
        page = (hit.document_id, hit.page_start)
        key = (*page, hit.text)
        if key in seen:
            continue
        seen.add(key)
        pages[page] += 1
        # Let other pages compete before accepting a third hit from one page.
        (primary if pages[page] <= 2 else deferred).append(hit)
    return (primary + deferred)[:limit]
