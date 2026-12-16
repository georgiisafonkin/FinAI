from dataclasses import dataclass
from uuid import UUID

from sqlalchemy import and_, delete, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from src.apps.documents.models import Document, Status
from src.apps.retrieval.models import Chunk
from src.apps.retrieval.schemas import Evidence


@dataclass(frozen=True)
class Space:
    provider: str
    model: str
    size: int


class ChunkRepository:
    def __init__(self, workspace: UUID, space: Space) -> None:
        self.space = space
        self.workspace = workspace
        self.compatible = and_(
            Chunk.embedding_provider == space.provider,
            Chunk.embedding_model == space.model,
            Chunk.dimension == space.size,
        )
        self.scope = and_(Document.workspace_id == workspace, Document.status == Status.ready)

    async def incompatible(self, session: AsyncSession) -> bool:
        dimension = await session.scalar(
            text(
                "SELECT atttypmod FROM pg_attribute "
                "WHERE attrelid = 'document_chunks'::regclass AND attname = 'embedding'"
            )
        )
        if dimension != self.space.size:
            raise RuntimeError(
                "Vector length mismatch. Apply the vector migration and reindex all documents."
            )
        query = (
            select(Chunk.id)
            .join(Document)
            .where(Document.workspace_id == self.workspace, ~self.compatible)
            .limit(1)
        )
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
        distance = Chunk.embedding.cosine_distance(vector)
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
