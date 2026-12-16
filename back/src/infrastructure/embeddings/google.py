import asyncio
import math

from google import genai
from google.genai import types

from src.core.config import Settings
from src.shared.errors import ProviderError


class GoogleEmbeddings:
    """Use distinct Content objects and omit task_type for Gemini Embedding 2."""

    def __init__(self, settings: Settings) -> None:
        self.model = settings.embedding_model
        self.dimension = settings.embedding_dimension
        self.slots = asyncio.Semaphore(2)
        attempts = settings.embedding_retries + 1
        self.deadline = settings.embedding_timeout_seconds * attempts + 10 * (attempts - 1)
        self.client = genai.Client(
            api_key=settings.embedding_api_key.get_secret_value(),
            vertexai=False,
            http_options=types.HttpOptions(
                base_url=str(settings.embedding_base_url) if settings.embedding_base_url else None,
                timeout=int(settings.embedding_timeout_seconds * 1000),
                retry_options=types.HttpRetryOptions(attempts=attempts, max_delay=10),
            ),
        )

    async def _embed(self, items: list[str]) -> list[list[float]]:
        contents = [types.Content(parts=[types.Part(text=item)]) for item in items]
        try:
            async with self.slots, asyncio.timeout(self.deadline):
                result = await self.client.aio.models.embed_content(
                    model=self.model,
                    contents=contents,
                    config=types.EmbedContentConfig(output_dimensionality=self.dimension),
                )
            if not result.embeddings or len(result.embeddings) != len(items):
                raise ProviderError()
            vectors = []
            for embedding in result.embeddings:
                values = embedding.values
                if values is None or len(values) != self.dimension:
                    raise ProviderError()
                norm = math.hypot(*values)
                if not math.isfinite(norm) or norm == 0:
                    raise ProviderError()
                vectors.append([v / norm for v in values])
            return vectors
        except Exception:
            raise ProviderError() from None

    async def documents(self, texts: list[str], title: str) -> list[list[float]]:
        return await self._embed([f"title: {title or 'none'} | text: {text}" for text in texts])

    async def query(self, question: str) -> list[float]:
        return (await self._embed([f"task: question answering | query: {question}"]))[0]

    async def close(self) -> None:
        await self.client.aio.aclose()
        self.client.close()
