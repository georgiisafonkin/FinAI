from dataclasses import dataclass
from typing import Protocol

from pydantic import BaseModel


@dataclass(frozen=True)
class Generation[T: BaseModel]:
    value: T
    model: str
    input_tokens: int | None
    output_tokens: int | None


class Generator(Protocol):
    async def generate[T: BaseModel](
        self, instructions: str, data: str, schema: type[T]
    ) -> Generation[T]: ...


class Embedder(Protocol):
    async def documents(self, texts: list[str], title: str) -> list[list[float]]: ...
    async def query(self, question: str) -> list[float]: ...
