import asyncio

from gigachat import Chat, Messages, MessagesRole
from pydantic import BaseModel

from src.core.config import Settings
from src.infrastructure.gigachat import create_client
from src.shared.errors import ProviderError
from src.shared.providers import Generation


class GigaChatGenerator:
    def __init__(self, settings: Settings, slot: asyncio.Lock) -> None:
        self.client = create_client(
            settings,
            credentials=settings.llm_api_key,
            base_url=settings.llm_base_url,
            model=settings.llm_model,
            timeout=settings.llm_timeout_seconds,
            retries=settings.llm_retries,
        )
        self.max_tokens = settings.llm_max_tokens
        self.temperature = settings.llm_temperature
        self.slot = slot
        self.deadline = (
            settings.llm_timeout_seconds * (settings.llm_retries + 1) + 10 * settings.llm_retries
        )

    async def generate[T: BaseModel](
        self, instructions: str, data: str, schema: type[T]
    ) -> Generation[T]:
        try:
            request = Chat(
                messages=[
                    Messages(role=MessagesRole.SYSTEM, content=instructions),
                    Messages(role=MessagesRole.USER, content=data),
                ],
                max_tokens=self.max_tokens,
                temperature=self.temperature,
            )
            async with self.slot, asyncio.timeout(self.deadline):
                reply, value = await self.client.achat_parse(
                    request, response_format=schema, strict=True
                )
            if reply.choices[0].finish_reason != "stop":
                raise ProviderError("incomplete_generation")
            return Generation(
                value, reply.model, reply.usage.prompt_tokens, reply.usage.completion_tokens
            )
        except ProviderError:
            raise
        except Exception:
            raise ProviderError() from None

    async def close(self) -> None:
        await self.client.aclose()
