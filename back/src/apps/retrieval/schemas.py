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
