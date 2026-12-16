import asyncio

from src.core.config import Settings
from src.infrastructure.embeddings.vectors import normalize
from src.infrastructure.gigachat import create_client
from src.shared.errors import ProviderError


class GigaChatEmbeddings:
    def __init__(self, settings: Settings, slot: asyncio.Lock) -> None:
        self.model = settings.embedding_model
        self.dimension = settings.embedding_dimension
        self.slot = slot
        retries = settings.embedding_retries
        self.deadline = settings.embedding_timeout_seconds * (retries + 1) + 10 * retries
        self.client = create_client(
            settings,
            credentials=settings.embedding_credentials,
            base_url=settings.embedding_base_url,
            model=self.model,
            timeout=settings.embedding_timeout_seconds,
            retries=retries,
        )

    async def _embed(self, texts: list[str]) -> list[list[float]]:
        try:
            async with self.slot, asyncio.timeout(self.deadline):
                result = await self.client.aembeddings(texts, model=self.model)
            if result.model and result.model.partition(":")[0] != self.model:
                raise ProviderError("model_mismatch")
            ordered = sorted(result.data, key=lambda item: item.index)
            if len(ordered) != len(texts) or any(
                item.index != index for index, item in enumerate(ordered)
            ):
                raise ProviderError("invalid_embedding_indices")
            return [normalize(item.embedding, self.dimension) for item in ordered]
        except ProviderError:
            raise
        except Exception:
            raise ProviderError() from None

    async def documents(self, texts: list[str], title: str) -> list[list[float]]:
        # EmbeddingsGigaR expects the original passages without a task instruction.
        return await self._embed(texts)

    async def query(self, question: str) -> list[float]:
        query = (
            f"Find a financial document passage that answers the question.\nQuestion: {question}"
        )
        return (await self._embed([query]))[0]

    async def close(self) -> None:
        await self.client.aclose()
