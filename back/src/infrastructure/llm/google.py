import asyncio

from langchain_google_genai import ChatGoogleGenerativeAI
from pydantic import BaseModel

from src.core.config import Settings
from src.shared.errors import ProviderError
from src.shared.providers import Generation


class GoogleGenerator:
    def __init__(self, settings: Settings) -> None:
        self.model = settings.llm_model
        self.slots = asyncio.Semaphore(2)
        attempts = settings.llm_retries + 1
        self.deadline = settings.llm_timeout_seconds * attempts + 10 * (attempts - 1)
        self.client = ChatGoogleGenerativeAI(
            model=self.model,
            api_key=settings.llm_api_key,
            vertexai=False,
            base_url=str(settings.llm_base_url) if settings.llm_base_url else None,
            max_tokens=settings.llm_max_tokens,
            temperature=settings.llm_temperature,
            request_timeout=settings.llm_timeout_seconds,
            retries=attempts,
            use_interactions_api=False,
        )

    async def generate[T: BaseModel](
        self, instructions: str, data: str, schema: type[T]
    ) -> Generation[T]:
        try:
            async with self.slots, asyncio.timeout(self.deadline):
                message = await self.client.ainvoke(
                    [("system", instructions), ("human", data)],
                    response_mime_type="application/json",
                    response_json_schema=schema.model_json_schema(),
                )
            value = schema.model_validate_json(message.text)
            usage = message.usage_metadata
            return Generation(
                value,
                self.model,
                usage["input_tokens"] if usage else None,
                usage["output_tokens"] if usage else None,
            )
        except Exception:
            raise ProviderError() from None

    async def close(self) -> None:
        await self.client.aclose()
