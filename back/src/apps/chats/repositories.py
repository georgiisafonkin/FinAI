from uuid import UUID

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.apps.chats.models import Chat, Message, MessageSource
from src.apps.documents.models import Document, Status
from src.apps.rag.schemas import Answer, HistoryEntry
from src.shared.api import Pagination
from src.shared.errors import AppError


def missing() -> AppError:
    return AppError("CHAT_NOT_FOUND", "Chat not found.")


class Chats:
    def __init__(self, session: AsyncSession, workspace: UUID) -> None:
        self.session = session
        self.workspace = workspace
        self.scope = Chat.workspace_id == workspace

    async def get(self, chat_id: UUID, *, lock: bool = False) -> Chat:
        query = select(Chat).where(self.scope, Chat.id == chat_id)
        chat = await self.session.scalar(query.with_for_update() if lock else query)
        if chat is None:
            raise missing()
        return chat

    async def page(self, pagination: Pagination) -> tuple[list[Chat], int]:
        total = await self.session.scalar(select(func.count()).select_from(Chat).where(self.scope))
        query = select(Chat).where(self.scope).order_by(Chat.updated_at.desc(), Chat.id.desc())
        return list(
            await self.session.scalars(query.limit(pagination.limit).offset(pagination.offset))
        ), total or 0

    async def delete(self, chat_id: UUID) -> None:
        if not await self.session.scalar(
            delete(Chat).where(self.scope, Chat.id == chat_id).returning(Chat.id)
        ):
            raise missing()

    async def history(self, chat_id: UUID, limit: int) -> list[HistoryEntry]:
        await self.get(chat_id)
        query = (
            select(Message)
            .join(Chat)
            .where(self.scope, Chat.id == chat_id)
            .order_by(Message.position.desc())
            .limit(limit)
        )
        rows = list(await self.session.scalars(query))
        return [HistoryEntry(role=row.role, content=row.content) for row in reversed(rows)]

    async def messages(
        self, chat_id: UUID, pagination: Pagination
    ) -> tuple[list[Message], list[MessageSource], int]:
        await self.get(chat_id)
        scope = (self.scope, Chat.id == chat_id)
        total = await self.session.scalar(
            select(func.count()).select_from(Message).join(Chat).where(*scope)
        )
        query = select(Message).join(Chat).where(*scope).order_by(Message.position)
        rows = list(
            await self.session.scalars(query.limit(pagination.limit).offset(pagination.offset))
        )
        sources = (
            select(MessageSource)
            .join(Message)
            .join(Chat)
            .where(*scope, Message.id.in_([row.id for row in rows]))
            .order_by(MessageSource.document_id)
        )
        return rows, list(await self.session.scalars(sources)), total or 0

    async def append(
        self, chat_id: UUID, question: str, answer: Answer, latency_ms: int
    ) -> tuple[Message, list[MessageSource]]:
        chat = await self.get(chat_id, lock=True)
        if answer.sources:
            ids = {citation.document_id for citation in answer.sources}
            # Recheck under a row lock in case a deletion raced generation.
            ready = (
                select(Document.id)
                .where(
                    Document.workspace_id == self.workspace,
                    Document.id.in_(ids),
                    Document.status == Status.ready,
                )
                .order_by(Document.id)
                .with_for_update(read=True)
            )
            if set(await self.session.scalars(ready)) != ids:
                raise AppError(
                    "DOCUMENT_CHANGED", "A cited document changed. Ask the question again."
                )

        last = await self.session.scalar(
            select(func.max(Message.position)).where(Message.chat_id == chat.id)
        )
        position = 0 if last is None else last + 1
        user = Message(chat_id=chat.id, role="user", content=question, position=position)
        assistant = Message(
            chat_id=chat.id,
            role="assistant",
            content=answer.content,
            position=position + 1,
            model=answer.model,
            input_tokens=answer.input_tokens,
            output_tokens=answer.output_tokens,
            latency_ms=latency_ms,
        )
        self.session.add_all([user, assistant])
        await self.session.flush()
        chat.updated_at = assistant.created_at
        sources = [
            MessageSource(
                message_id=assistant.id,
                document_id=s.document_id,
                live_document_id=s.document_id,
                filename=s.filename,
                pages=s.pages,
            )
            for s in answer.sources
        ]
        self.session.add_all(sources)
        return assistant, sources
