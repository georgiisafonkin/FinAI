from dataclasses import dataclass
from uuid import UUID, uuid4

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    CheckConstraint,
    ColumnElement,
    ForeignKey,
    Index,
    UniqueConstraint,
    and_,
    literal_column,
)
from sqlalchemy.dialects.postgresql import TSVECTOR
from sqlalchemy.orm import Mapped, mapped_column

from src.core.config import Settings
from src.infrastructure.database.base import Base

# Keep this static expression identical to the GIN index in migration 0004.
KEYWORDS = literal_column(
    "(to_tsvector('russian'::regconfig, text) || to_tsvector('english'::regconfig, text))",
    TSVECTOR(),
)


class Chunk(Base):
    __tablename__ = "document_chunks"
    __table_args__ = (
        Index("ix_document_chunks_keywords", KEYWORDS, postgresql_using="gin"),
        UniqueConstraint("document_id", "chunk_index", name="uq_document_chunk"),
        CheckConstraint(
            "chunk_index >= 0 AND page_start >= 1 AND page_end >= page_start", name="valid_position"
        ),
        CheckConstraint("dimension = vector_dims(embedding)", name="valid_dimension"),
        CheckConstraint(
            "(embedding_provider = 'cloudru' AND embedding_model = 'ai-sage/Giga-Embeddings-instruct-480M' AND dimension = 1024) OR "
            "(embedding_provider = 'google_genai' AND dimension = 768) OR "
            "(embedding_provider = 'gigachat' AND embedding_model = 'EmbeddingsGigaR' AND dimension = 2560)",
            name="valid_embedding_space",
        ),
    )
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    document_id: Mapped[UUID] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"))
    chunk_index: Mapped[int]
    text: Mapped[str]
    page_start: Mapped[int]
    page_end: Mapped[int]
    embedding_provider: Mapped[str]
    embedding_model: Mapped[str]
    dimension: Mapped[int]
    embedding: Mapped[list[float]] = mapped_column(Vector())


@dataclass(frozen=True)
class Space:
    provider: str
    model: str
    size: int

    @classmethod
    def from_settings(cls, settings: Settings) -> "Space":
        return cls(
            settings.embedding_provider, settings.embedding_model, settings.embedding_dimension
        )

    def matches(self) -> ColumnElement[bool]:
        return and_(
            Chunk.embedding_provider == self.provider,
            Chunk.embedding_model == self.model,
            Chunk.dimension == self.size,
        )
