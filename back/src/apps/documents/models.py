from datetime import datetime
from enum import StrEnum
from uuid import UUID

from sqlalchemy import CheckConstraint, Enum, ForeignKey, Index, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from src.infrastructure.database.base import Base, Record


class Status(StrEnum):
    pending = "pending"
    processing = "processing"
    ready = "ready"
    failed = "failed"
    deleting = "deleting"


class Document(Record, Base):
    __tablename__ = "documents"
    __table_args__ = (
        UniqueConstraint("workspace_id", "sha256", name="uq_workspace_sha256"),
        Index("ix_documents_order", "workspace_id", "created_at", "id"),
        Index("ix_documents_work", "workspace_id", "status", "id"),
        CheckConstraint("size_bytes > 0 AND length(sha256) = 64", name="valid_file"),
        CheckConstraint(
            "status != 'ready' OR (page_count IS NOT NULL AND page_count > 0)", name="ready_pages"
        ),
    )
    workspace_id: Mapped[UUID] = mapped_column(ForeignKey("workspaces.id"))
    filename: Mapped[str]
    object_key: Mapped[str] = mapped_column(unique=True)
    content_type: Mapped[str]
    size_bytes: Mapped[int]
    sha256: Mapped[str]
    status: Mapped[Status] = mapped_column(Enum(Status, native_enum=False, create_constraint=True))
    page_count: Mapped[int | None]
    failure_code: Mapped[str | None]
    failure_message: Mapped[str | None]
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


class UploadIntent(Base):
    """Durable cleanup record until the document and its object are published together."""

    __tablename__ = "upload_intents"
    object_key: Mapped[str] = mapped_column(primary_key=True)
    workspace_id: Mapped[UUID] = mapped_column(ForeignKey("workspaces.id"), index=True)
