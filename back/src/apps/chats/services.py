import asyncio
from collections import defaultdict
from time import monotonic
from uuid import UUID
from weakref import WeakValueDictionary

from src.apps.chats.models import Chat, Message, MessageSource
from src.apps.chats.repositories import Chats
from src.apps.chats.schemas import ChatView, MessageView, Source
from src.apps.rag.graph.workflow import RagService
from src.core.logging import event, log_context, stage
from src.infrastructure.database.base import Sessions
from src.shared.api import Page, Pagination


def view(row: Message, sources: list[MessageSource]) -> MessageView:
    return MessageView(
        id=row.id,
        chat_id=row.chat_id,
        role=row.role,
        content=row.content,
        created_at=row.created_at,
        sources=[
            Source(
                document_id=s.document_id,
                filename=s.filename,
                pages=s.pages,
                is_deleted=s.live_document_id is None,
            )
            for s in sources
        ],
    )


class ChatService:
    def __init__(self, sessions: Sessions, rag: RagService, history_limit: int) -> None:
        self.sessions = sessions
        self.rag = rag
        self.history_limit = history_limit
        self.locks: WeakValueDictionary[UUID, asyncio.Lock] = WeakValueDictionary()

    async def create(self, workspace: UUID, title: str) -> ChatView:
        async with self.sessions.begin() as session:
            chat = Chat(workspace_id=workspace, title=title)
            session.add(chat)
        event("chat.created", chat_id=chat.id)
        return ChatView.model_validate(chat)

    async def list_chats(self, workspace: UUID, pagination: Pagination) -> Page[ChatView]:
        async with self.sessions() as session:
            chats, total = await Chats(session, workspace).page(pagination)
        return Page(
            items=[ChatView.model_validate(chat) for chat in chats],
            total=total,
            limit=pagination.limit,
            offset=pagination.offset,
        )

    async def delete(self, workspace: UUID, chat_id: UUID) -> None:
        async with self.sessions.begin() as session:
            await Chats(session, workspace).delete(chat_id)
        event("chat.deleted", chat_id=chat_id)

    async def messages(
        self, workspace: UUID, chat_id: UUID, pagination: Pagination
    ) -> Page[MessageView]:
        async with self.sessions() as session:
            rows, sources, total = await Chats(session, workspace).messages(chat_id, pagination)
        grouped: defaultdict[UUID, list[MessageSource]] = defaultdict(list)
        for source in sources:
            grouped[source.message_id].append(source)
        return Page(
            items=[view(row, grouped[row.id]) for row in rows],
            total=total,
            limit=pagination.limit,
            offset=pagination.offset,
        )

    async def ask(self, workspace: UUID, chat_id: UUID, question: str) -> MessageView:
        # Serialize follow-ups in one chat without holding a connection during inference.
        with log_context(chat_id=chat_id), stage("chat.turn") as stats:
            async with self.locks.setdefault(chat_id, asyncio.Lock()):
                async with self.sessions() as session:
                    history = await Chats(session, workspace).history(chat_id, self.history_limit)
                event("chat.history.loaded", messages=len(history))
                started = monotonic()
                result = await self.rag.answer(workspace, question, history)
                elapsed = int((monotonic() - started) * 1000)
                async with self.sessions.begin() as session:
                    reply, sources = await Chats(session, workspace).append(
                        chat_id, question, result, elapsed
                    )
                stats.update(message_id=reply.id, sources=len(sources), rag_ms=elapsed)
                return view(reply, sources)
