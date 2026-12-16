from typing import Annotated, Literal, Self

from pydantic import AnyHttpUrl, Field, FilePath, SecretStr, StringConstraints, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL

type Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
type Secret = Annotated[SecretStr, Field(min_length=1)]
CLOUDRU_URL = "https://foundation-models.api.cloud.ru/v1"
EMBEDDING_DEFAULTS = {
    "cloudru": ("ai-sage/Giga-Embeddings-instruct-480M", 1024),
    "gigachat": ("EmbeddingsGigaR", 2560),
    "google_genai": ("gemini-embedding-2", 768),
}


def default_llm_model(data: dict[str, object]) -> str:
    return "gemini-3.5-flash-lite" if data["llm_provider"] == "google_genai" else "GigaChat-2-Max"


class DatabaseSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", extra="ignore", env_ignore_empty=True, hide_input_in_errors=True
    )

    postgres_host: Name = "127.0.0.1"
    postgres_port: int = Field(5432, ge=1, le=65535)
    postgres_db: Name = "finai"
    postgres_user: Name = "finai"
    postgres_password: Secret

    @property
    def database_url(self) -> URL:
        return URL.create(
            "postgresql+asyncpg",
            username=self.postgres_user,
            password=self.postgres_password.get_secret_value(),
            host=self.postgres_host,
            port=self.postgres_port,
            database=self.postgres_db,
        )


class OriginSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", hide_input_in_errors=True)
    allowed_origins: list[str] = ["http://localhost:3000"]


class Settings(DatabaseSettings):
    minio_endpoint: Name = "127.0.0.1:9000"
    minio_bucket: Name = "finai-pdfs"
    minio_secure: bool = False
    minio_access_key: Annotated[SecretStr, Field(min_length=3)]
    minio_secret_key: Annotated[SecretStr, Field(min_length=8)]
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    llm_provider: Literal["gigachat", "google_genai"] = "gigachat"
    llm_model: Name = Field(default_factory=default_llm_model)
    llm_api_key: Secret
    llm_max_tokens: int = Field(2000, ge=1, le=65536)
    llm_temperature: float | None = Field(None, ge=0, le=2)
    llm_base_url: AnyHttpUrl | None = None
    llm_timeout_seconds: float = Field(60, gt=0, le=300)
    llm_retries: int = Field(2, ge=0, le=5)
    gigachat_scope: Literal["GIGACHAT_API_PERS", "GIGACHAT_API_B2B", "GIGACHAT_API_CORP"] = (
        "GIGACHAT_API_PERS"
    )
    gigachat_ca_file: FilePath | None = None

    embedding_provider: Literal["gigachat", "google_genai", "cloudru"] = "gigachat"
    embedding_model: Name = Field(
        default_factory=lambda data: EMBEDDING_DEFAULTS[data["embedding_provider"]][0]
    )
    embedding_api_key: Secret | None = None
    embedding_dimension: int = Field(
        default_factory=lambda data: EMBEDDING_DEFAULTS[data["embedding_provider"]][1]
    )
    embedding_base_url: AnyHttpUrl | None = None
    embedding_timeout_seconds: float = Field(30, gt=0, le=300)
    embedding_retries: int = Field(2, ge=0, le=5)
    embedding_batch_size: int = Field(8, ge=1, le=32)

    document_max_size_mb: int = Field(20, ge=1, le=100)
    indexing_concurrency: int = Field(1, ge=1, le=4)
    chunk_size: int = Field(1000, ge=1, le=4000)
    chunk_overlap: int = Field(200, ge=0)
    retrieval_top_k: int = Field(5, ge=1, le=50)
    retrieval_min_score: float = Field(0.5, ge=-1, le=1)
    chat_history_limit: int = Field(10, ge=0, le=50)
    rag_max_context_tokens: int = Field(8000, ge=1, le=100000)

    @property
    def embedding_credentials(self) -> SecretStr:
        if self.embedding_api_key is not None:
            return self.embedding_api_key
        if self.llm_provider == self.embedding_provider == "gigachat":
            return self.llm_api_key
        raise ValueError("Set EMBEDDING_API_KEY for the selected embedding provider.")

    @model_validator(mode="after")
    def check_settings(self) -> Self:
        if self.chunk_overlap >= self.chunk_size:
            raise ValueError("CHUNK_OVERLAP must be smaller than CHUNK_SIZE.")
        model, dimension = EMBEDDING_DEFAULTS[self.embedding_provider]
        if self.embedding_base_url and (
            self.embedding_provider == "cloudru"
            or self.embedding_base_url.host == "foundation-models.api.cloud.ru"
        ):
            if (
                self.embedding_provider != "cloudru"
                or str(self.embedding_base_url).rstrip("/") != CLOUDRU_URL
            ):
                raise ValueError(
                    f"Use EMBEDDING_PROVIDER=cloudru with EMBEDDING_BASE_URL={CLOUDRU_URL}."
                )
        if self.embedding_provider != "google_genai" and self.embedding_model != model:
            raise ValueError(
                f"Use EMBEDDING_MODEL={model} with the {self.embedding_provider} adapter."
            )
        if self.embedding_dimension != dimension:
            raise ValueError(
                f"Use EMBEDDING_DIMENSION={dimension} for {self.embedding_provider} and reindex after switching models."
            )
        if any(
            not secret.get_secret_value().strip()
            for secret in (
                self.llm_api_key,
                self.embedding_credentials,
                self.minio_access_key,
                self.minio_secret_key,
                self.postgres_password,
            )
        ):
            raise ValueError("Credentials must be nonblank.")
        return self
