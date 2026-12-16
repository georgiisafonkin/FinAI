import asyncio
import logging

import httpx
from pydantic import BaseModel

from src.core.config import CLOUDRU_URL, Settings
from src.core.logging import event
from src.infrastructure.embeddings.vectors import normalize
from src.shared.errors import ProviderError


class VectorItem(BaseModel):
    index: int
    embedding: list[float]


class EmbeddingResponse(BaseModel):
    model: str
    data: list[VectorItem]


class CloudRuEmbeddings:
    def __init__(self, settings: Settings) -> None:
        self.model = settings.embedding_model
        self.dimension = settings.embedding_dimension
        self.timeout = settings.embedding_timeout_seconds
        self.retries = settings.embedding_retries
        self.slot = asyncio.Lock()
        self.client = httpx.AsyncClient(
            base_url=CLOUDRU_URL,
            headers={
                "Authorization": f"Bearer {settings.embedding_credentials.get_secret_value()}"
            },
            timeout=self.timeout,
        )

    async def _embed(self, texts: list[str]) -> list[list[float]]:
        async with self.slot:
            for attempt in range(self.retries + 1):
                try:
                    async with asyncio.timeout(self.timeout):
                        response = await self.client.post(
                            "embeddings", json={"model": self.model, "input": texts}
                        )
                    response.raise_for_status()
                    result = EmbeddingResponse.model_validate_json(response.content)
                    if result.model != self.model:
                        raise ProviderError("model_mismatch")
                    ordered = sorted(result.data, key=lambda row: row.index)
                    if [row.index for row in ordered] != list(range(len(texts))):
                        raise ProviderError("invalid_embedding_indices")
                    return [normalize(row.embedding, self.dimension) for row in ordered]
                except ProviderError:
                    raise
                except httpx.HTTPStatusError as exc:
                    if (
                        exc.response.status_code not in {408, 429, 500, 502, 503, 504}
                        or attempt == self.retries
                    ):
                        raise ProviderError() from None
                except (TimeoutError, httpx.TransportError):
                    if attempt == self.retries:
                        raise ProviderError() from None
                except Exception:
                    raise ProviderError("invalid_response") from None
                event(
                    "provider.retry",
                    level=logging.WARNING,
                    provider="cloudru",
                    retry=attempt + 1,
                    max_retries=self.retries,
                    delay_ms=min(2**attempt, 10) * 1000,
                )
                await asyncio.sleep(min(2**attempt, 10))
        raise ProviderError()

    async def documents(self, texts: list[str], title: str) -> list[list[float]]:
        return await self._embed(texts)

    async def query(self, question: str) -> list[float]:
        return (
            await self._embed(
                [
                    f"Instruct: Retrieve financial passages that answer the question.\nQuery: {question}"
                ]
            )
        )[0]

    async def close(self) -> None:
        await self.client.aclose()
