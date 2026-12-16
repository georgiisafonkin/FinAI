from uuid import UUID, uuid4

from pgvector.sqlalchemy import Vector
from sqlalchemy import CheckConstraint, ForeignKey, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from src.core.config import VECTOR_SIZE
from src.infrastructure.database.base import Base


class Chunk(Base):
    __tablename__ = "document_chunks"
    __table_args__ = (
        UniqueConstraint("document_id", "chunk_index", name="uq_document_chunk"),
        CheckConstraint(
            "chunk_index >= 0 AND page_start >= 1 AND page_end >= page_start", name="valid_position"
        ),
        CheckConstraint("dimension = vector_dims(embedding)", name="valid_dimension"),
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
    embedding: Mapped[list[float]] = mapped_column(Vector(VECTOR_SIZE))
