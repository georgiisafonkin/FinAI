from dataclasses import dataclass
from functools import lru_cache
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


@lru_cache(maxsize=32)
def answer_schema(labels: tuple[str, ...]) -> type[Grounded]:
    """Constrain generation to this label set. Only server-issued labels are cached."""

    # Keep local parsing as list[str] so a provider ignoring the enum reaches
    # citation validation and can be corrected instead of becoming a 502.
    class CitedAnswer(Grounded):
        chunk_ids: list[str] = Field(
            description="Exact chunk_id values from supporting passages. Empty if unsupported.",
            json_schema_extra={"items": {"type": "string", "enum": list(labels)}},
        )

    return CitedAnswer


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
