from datetime import datetime
from typing import Literal
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, Index, Integer, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from src.infrastructure.database.base import Base, Record


class Chat(Record, Base):
    __tablename__ = "chats"
    __table_args__ = (
        CheckConstraint("title ~ '[^[:space:]]'", name="nonblank_title"),
        Index("ix_chats_order", "workspace_id", "updated_at", "id"),
    )
    workspace_id: Mapped[UUID] = mapped_column(ForeignKey("workspaces.id"))
    title: Mapped[str]
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Message(Record, Base):
    __tablename__ = "messages"
    __table_args__ = (
        UniqueConstraint("chat_id", "position", name="uq_message_position"),
        CheckConstraint("position >= 0 AND role IN ('user','assistant')", name="valid_message"),
    )
    chat_id: Mapped[UUID] = mapped_column(ForeignKey("chats.id", ondelete="CASCADE"))
    position: Mapped[int]
    role: Mapped[Literal["user", "assistant"]] = mapped_column(String)
    content: Mapped[str]
    model: Mapped[str | None]
    input_tokens: Mapped[int | None]
    output_tokens: Mapped[int | None]
    latency_ms: Mapped[int | None]


class MessageSource(Base):
    __tablename__ = "message_sources"
    message_id: Mapped[UUID] = mapped_column(
        ForeignKey("messages.id", ondelete="CASCADE"), primary_key=True
    )
    document_id: Mapped[UUID] = mapped_column(primary_key=True)
    live_document_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("documents.id", ondelete="SET NULL"), index=True
    )
    filename: Mapped[str]
    pages: Mapped[list[int]] = mapped_column(ARRAY(Integer))
    __table_args__ = (
        CheckConstraint(
            "live_document_id IS NULL OR live_document_id = document_id", name="immutable_source"
        ),
        CheckConstraint("cardinality(pages) > 0 AND 0 < ALL(pages)", name="valid_pages"),
    )
