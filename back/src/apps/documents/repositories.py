from uuid import UUID

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.apps.documents.models import Document, Status, UploadIntent
from src.apps.retrieval.models import Chunk, Space
from src.shared.api import Pagination
from src.shared.errors import AppError


class Documents:
    def __init__(self, session: AsyncSession, workspace: UUID) -> None:
        self.session = session
        self.workspace = workspace
        self.scope = Document.workspace_id == workspace

    async def find_hash(self, digest: str) -> UUID | None:
        return await self.session.scalar(
            select(Document.id).where(self.scope, Document.sha256 == digest)
        )

    async def pending_uploads(self) -> list[str]:
        return list(
            await self.session.scalars(
                select(UploadIntent.object_key).where(UploadIntent.workspace_id == self.workspace)
            )
        )

    async def has_intent(self, key: str) -> bool:
        return (
            await self.session.scalar(
                select(UploadIntent.object_key)
                .where(UploadIntent.workspace_id == self.workspace, UploadIntent.object_key == key)
                .with_for_update()
            )
            is not None
        )

    async def clear_intent(self, key: str) -> None:
        await self.session.execute(
            delete(UploadIntent).where(
                UploadIntent.workspace_id == self.workspace, UploadIntent.object_key == key
            )
        )

    async def page(self, pagination: Pagination) -> tuple[list[Document], int]:
        query = (
            select(Document)
            .where(self.scope)
            .order_by(Document.created_at.desc(), Document.id.desc())
        )
        total = await self.session.scalar(
            select(func.count()).select_from(Document).where(self.scope)
        )
        return list(
            await self.session.scalars(query.limit(pagination.limit).offset(pagination.offset))
        ), total or 0

    async def transition(
        self,
        document_id: UUID,
        expected: Status,
        target: Status,
        pages: int | None = None,
        failure: AppError | None = None,
    ) -> Document | None:
        return await self.session.scalar(
            update(Document)
            .where(self.scope, Document.id == document_id, Document.status == expected)
            .values(
                status=target,
                page_count=pages,
                failure_code=failure.error.code if failure else None,
                failure_message=failure.error.message if failure else None,
            )
            .returning(Document)
        )

    async def exists(self, document_id: UUID) -> bool:
        return (
            await self.session.scalar(
                select(Document.id).where(self.scope, Document.id == document_id)
            )
            is not None
        )

    async def mark_deleting(self, document_id: UUID) -> str | None:
        return await self.session.scalar(
            update(Document)
            .where(self.scope, Document.id == document_id)
            .values(status=Status.deleting)
            .returning(Document.object_key)
        )

    async def remove(self, document_id: UUID) -> None:
        await self.session.execute(
            delete(Document).where(
                self.scope, Document.id == document_id, Document.status == Status.deleting
            )
        )

    async def queue_reindex(self, space: Space, *, document_id: UUID | None = None) -> int:
        incompatible = (
            select(Chunk.id).where(Chunk.document_id == Document.id, ~space.matches()).exists()
        )
        queued = (
            update(Document)
            .where(
                self.scope,
                Document.status == Status.ready,
                Document.id == document_id if document_id is not None else incompatible,
            )
            .values(status=Status.pending, page_count=None)
            .returning(Document.id)
            .cte("queued")
        )
        return await self.session.scalar(select(func.count()).select_from(queued)) or 0

    async def recover(self) -> list[tuple[UUID, Status]]:
        await self.session.execute(
            update(Document)
            .where(self.scope, Document.status == Status.processing)
            .values(status=Status.pending)
        )
        rows = await self.session.execute(
            select(Document.id, Document.status)
            .where(self.scope, Document.status.in_([Status.pending, Status.deleting]))
            .order_by(Document.status, Document.created_at, Document.id)
        )
        return [(item, status) for item, status in rows]
