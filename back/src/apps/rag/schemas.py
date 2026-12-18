from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field, WithJsonSchema


class HistoryEntry(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class Rewrite(BaseModel):
    query: str = Field(min_length=1, max_length=4000)


Gap = Literal["period", "full_year", "metric", "breakdown", "cause", "comparison", "other"]


class Claim(BaseModel):
    text: str
    entity: str
    chunk_ids: list[str]


class Grounded(BaseModel):
    claims: list[Claim]
    missing: list[Gap]


@lru_cache(maxsize=32)
def answer_schema(labels: tuple[str, ...]) -> type[Grounded]:
    """Constrain generation to this label set. Only server-issued labels are cached."""

    # Keep local parsing as list[str] so a provider ignoring the enum reaches
    # citation validation and can be corrected instead of becoming a 502.
    item = Claim.model_json_schema()
    item["properties"]["chunk_ids"]["items"]["enum"] = list(labels)

    class CitedAnswer(Grounded):
        claims: Annotated[list[Claim], WithJsonSchema({"type": "array", "items": item})]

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
