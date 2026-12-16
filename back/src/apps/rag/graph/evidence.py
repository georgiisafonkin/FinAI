import json
import logging
import re
from uuid import UUID

from src.apps.retrieval.schemas import Evidence
from src.core.logging import event

# Include JSON punctuation, escaped characters, IDs and numbers in the estimate.
PIECES = re.compile(r"[A-Za-z]+|[А-Яа-яЁё]+|[0-9]+|\s+|.", re.DOTALL)


def encode(value: object) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def references(evidence: list[Evidence]) -> dict[str, Evidence]:
    """Short IDs are valid only within the exact ordered evidence for this generation."""
    return {f"source_{i}": hit for i, hit in enumerate(evidence, 1)}


def passage(chunk: Evidence, label: str, document: int) -> dict[str, str | int]:
    return {
        "document": document,
        "chunk_id": label,
        "filename": chunk.filename,
        "page": chunk.page_start,
        "chunk_index": chunk.chunk_index,
        "text": chunk.text,
    }


def passages(evidence: list[Evidence]) -> list[dict[str, str | int]]:
    documents: dict[UUID, int] = {}
    return [
        passage(hit, label, documents.setdefault(hit.document_id, len(documents) + 1))
        for label, hit in references(evidence).items()
    ]


def estimate_tokens(serialized: str) -> int:
    """Estimate English, Russian and numeric table token counts without a provider call."""
    total = 0
    for match in PIECES.finditer(serialized):
        piece = match.group()
        if piece.isspace():
            # A single space usually forms part of the next word.
            total += len(piece) // 2
        elif piece.isascii() and piece.isalpha():
            total += (len(piece) + 3) // 4
        elif piece.isdecimal() or "а" <= piece[0].lower() <= "я" or piece[0] in "Ёё":
            total += (len(piece) + 2) // 3
        else:
            total += len(piece.encode("utf-8"))
    return total


def select_evidence(hits: list[Evidence], budget: int, previous: list[Evidence]) -> list[Evidence]:
    """Pack whole passages. On a second pass give unseen matches first choice of space."""
    seen = {hit.chunk_id for hit in previous}
    matches = [hit for hit in hits if not hit.neighbor]
    if seen:
        matches.sort(key=lambda hit: hit.chunk_id in seen)

    used = 2  # JSON array brackets
    selected: list[Evidence] = []
    included: set[UUID] = set()
    for hit in matches + [h for h in hits if h.neighbor]:
        if hit.neighbor and not any(
            other.document_id == hit.document_id
            and not other.neighbor
            and abs(other.chunk_index - hit.chunk_index) == 1
            and abs(other.page_start - hit.page_start) <= 1
            for other in selected
        ):
            continue
        if hit.chunk_id in included:
            continue
        # Up to 100 matches and 12 neighbors. All label and document numbers
        # fit in one three-digit group, independent of final reading order.
        cost = estimate_tokens(encode(passage(hit, "source_1", 1))) + int(bool(selected))
        fits = used + cost <= budget
        event(
            "rag.evidence.candidate",
            level=logging.DEBUG,
            document_id=hit.document_id,
            page=hit.page_start,
            chunk_index=hit.chunk_index,
            neighbor=hit.neighbor,
            estimated_tokens=cost,
            selected=fits,
            expanded=bool(previous),
        )
        if fits:
            selected.append(hit)
            included.add(hit.chunk_id)
            used += cost

    event(
        "rag.evidence.selected",
        matches=len(matches),
        passages=len(selected),
        estimated_tokens=used,
        budget=budget,
        expanded=bool(previous),
        new_passages=len(included - seen),
    )
    # Keep adjacent rows and headings in reading order within each document.
    order = {doc: i for i, doc in enumerate(dict.fromkeys(hit.document_id for hit in selected))}
    return sorted(selected, key=lambda hit: (order[hit.document_id], hit.chunk_index))
