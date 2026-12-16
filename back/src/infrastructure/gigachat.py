import ssl

from gigachat import GigaChatAsyncClient
from pydantic import AnyHttpUrl, SecretStr

from src.core.config import Settings


def create_client(
    settings: Settings,
    *,
    credentials: SecretStr,
    base_url: AnyHttpUrl | None,
    model: str,
    timeout: float,
    retries: int,
) -> GigaChatAsyncClient:
    context = ssl.create_default_context()
    if settings.gigachat_ca_file:
        context.load_verify_locations(cafile=settings.gigachat_ca_file)
    return GigaChatAsyncClient(
        credentials=credentials.get_secret_value(),
        scope=settings.gigachat_scope,
        base_url=str(base_url) if base_url else "https://api.giga.chat/v1",
        ssl_context=context,
        model=model,
        timeout=timeout,
        max_retries=retries,
    )
