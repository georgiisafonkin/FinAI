from itertools import islice
from typing import BinaryIO
from uuid import UUID

from anyio import to_thread
from sqlalchemy.ext.asyncio import AsyncSession

from src.apps.retrieval.extraction import Extractor
from src.apps.retrieval.models import Chunk
from src.apps.retrieval.repositories import ChunkRepository, Space
from src.apps.retrieval.schemas import Evidence
from src.core.config import Settings
from src.infrastructure.database.base import Sessions
from src.shared.errors import AppError
from src.shared.providers import Embedder


class Retrieval:
    def __init__(self, sessions: Sessions, embedder: Embedder, settings: Settings) -> None:
        self.sessions = sessions
        self.embedder = embedder
        self.space = Space(
            settings.embedding_provider, settings.embedding_model, settings.embedding_dimension
        )
        self.size = settings.chunk_size
        self.overlap = settings.chunk_overlap
        self.batch_size = settings.embedding_batch_size
        self.threshold = settings.retrieval_min_score
        self.limit = settings.retrieval_top_k

    async def check_space(self, workspace: UUID) -> None:
        async with self.sessions() as session:
            if await ChunkRepository(workspace, self.space).incompatible(session):
                raise RuntimeError(
                    "Incompatible embedding space. Restore the previous embedding settings or reindex every document before starting."
                )

    async def available(self, workspace: UUID) -> bool:
        async with self.sessions() as session:
            return await ChunkRepository(workspace, self.space).available(session)

    async def embed_query(self, query: str) -> list[float]:
        return await self.embedder.query(query)

    async def search(self, workspace: UUID, vector: list[float]) -> list[Evidence]:
        async with self.sessions() as session:
            return await ChunkRepository(workspace, self.space).nearest(
                session, vector, self.threshold, self.limit
            )

    async def reset(self, session: AsyncSession, workspace: UUID, document_id: UUID) -> None:
        await ChunkRepository(workspace, self.space).reset(session, document_id)

    async def index(self, workspace: UUID, document_id: UUID, filename: str, file: BinaryIO) -> int:
        repository = ChunkRepository(workspace, self.space)
        extractor = Extractor(self.size, self.overlap)
        passages = extractor.passages(file)
        count = 0
        try:
            while batch := await to_thread.run_sync(
                lambda: list(islice(passages, self.batch_size))
            ):
                vectors = await self.embedder.documents([p.text for p in batch], filename)
                async with self.sessions.begin() as session:
                    if not await repository.lock_processing(session, document_id):
                        return 0  # Deletion won while this batch was in flight.
                    for passage, vector in zip(batch, vectors, strict=True):
                        session.add(
                            Chunk(
                                document_id=document_id,
                                chunk_index=count,
                                text=passage.text,
                                page_start=passage.page,
                                page_end=passage.page,
                                embedding=vector,
                                embedding_provider=self.space.provider,
                                embedding_model=self.space.model,
                                dimension=self.space.size,
                            )
                        )
                        count += 1
        finally:
            await to_thread.run_sync(passages.close)

        if not count:
            raise AppError(
                "OCR_REQUIRED", "No text could be extracted. A searchable PDF is required."
            )
        return extractor.page_count
