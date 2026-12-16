from typing import Annotated, Any

from fastapi import Query
from pydantic import BaseModel, Field

from src.shared.errors import ErrorResponse


class Pagination(BaseModel):
    limit: int = Field(20, ge=1, le=100, description="Maximum number of items to return.")
    offset: int = Field(0, ge=0, le=2147483647, description="Number of items to skip.")


Paging = Annotated[Pagination, Query()]


class Page[T](BaseModel):
    items: list[T] = Field(description="Items in the requested order.")
    total: int = Field(description="Total matches before pagination.")
    limit: int = Field(description="Requested page size.")
    offset: int = Field(description="Requested starting position.")


def errors(descriptions: dict[int, str] | None = None) -> dict[int | str, dict[str, Any]]:
    responses = {
        422: "Invalid request.",
        500: "Unexpected service failure.",
        503: "Database or storage unavailable.",
    }
    responses.update(descriptions or {})
    return {
        status: {"model": ErrorResponse, "description": description}
        for status, description in responses.items()
    }
