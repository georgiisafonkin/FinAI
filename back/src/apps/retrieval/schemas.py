from dataclasses import dataclass
from uuid import UUID


@dataclass(frozen=True)
class Evidence:
    chunk_id: UUID
    document_id: UUID
    filename: str
    page_start: int
    page_end: int
    text: str
    score: float
    chunk_index: int = 0
    neighbor: bool = False
    support_for: UUID | None = None
