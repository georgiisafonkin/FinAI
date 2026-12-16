from dataclasses import dataclass
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field


class HistoryEntry(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class Rewrite(BaseModel):
    query: str = Field(min_length=1, max_length=4000)


class Grounded(BaseModel):
    supported: bool
    answer: str
    chunk_ids: list[str]


@dataclass(frozen=True)
class Citation:
    document_id: UUID
    filename: str
    pages: list[int]


@dataclass(frozen=True)
class Answer:
    content: str
    sources: list[Citation]
    model: str | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None
