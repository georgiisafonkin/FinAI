from uuid import UUID

from sqlalchemy import and_, case, delete, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from src.apps.documents.models import Document, Status
from src.apps.retrieval.models import Chunk, Space
from src.apps.retrieval.schemas import Evidence


class ChunkRepository:
    def __init__(self, workspace: UUID, space: Space) -> None:
        self.workspace = workspace
        self.compatible = space.matches()
        self.scope = and_(Document.workspace_id == workspace, Document.status == Status.ready)

    async def incompatible(self, session: AsyncSession) -> bool:
        dimension = await session.scalar(
            text(
                "SELECT atttypmod FROM pg_attribute "
                "WHERE attrelid = 'document_chunks'::regclass AND attname = 'embedding'"
            )
        )
        # Revision 0002 enforces each provider's length via check constraints.
        if dimension != -1:
            raise RuntimeError("Apply the embedding migration with 'uv run alembic upgrade head'.")
        query = select(Chunk.id).join(Document).where(self.scope, ~self.compatible).limit(1)
        return await session.scalar(query) is not None

    async def available(self, session: AsyncSession) -> bool:
        query = select(Chunk.id).join(Document).where(self.scope, self.compatible).limit(1)
        return await session.scalar(query) is not None

    async def lock_processing(self, session: AsyncSession, document_id: UUID) -> bool:
        query = (
            select(Document.id)
            .where(
                Document.workspace_id == self.workspace,
                Document.id == document_id,
                Document.status == Status.processing,
            )
            .with_for_update()
        )
        return await session.scalar(query) is not None

    async def reset(self, session: AsyncSession, document_id: UUID) -> None:
        if await self.lock_processing(session, document_id):
            await session.execute(delete(Chunk).where(Chunk.document_id == document_id))

    async def nearest(
        self, session: AsyncSession, vector: list[float], threshold: float, limit: int
    ) -> list[Evidence]:
        # PostgreSQL may reorder WHERE predicates. Never evaluate cosine distance
        # for another space, even while pending documents still have old vectors.
        distance = case((self.compatible, Chunk.embedding.cosine_distance(vector)))
        query = (
            select(
                Chunk.id,
                Chunk.document_id,
                Document.filename,
                Chunk.page_start,
                Chunk.page_end,
                Chunk.text,
                (1.0 - distance).label("similarity"),
            )
            .join(Document)
            .where(self.scope, self.compatible, distance <= 1.0 - threshold)
            .order_by(distance, Chunk.id)
            .limit(limit)
        )
        return [Evidence(*row) for row in await session.execute(query)]
