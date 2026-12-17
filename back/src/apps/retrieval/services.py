import logging
import re
from dataclasses import replace
from itertools import islice
from typing import BinaryIO
from uuid import UUID

from anyio import to_thread
from sqlalchemy.ext.asyncio import AsyncSession

from src.apps.retrieval.extraction import Extractor, Passage
from src.apps.retrieval.models import Chunk, Space
from src.apps.retrieval.ranking import MAX_REPORTS, YEAR, rerank, statement_patterns
from src.apps.retrieval.repositories import ChunkRepository
from src.apps.retrieval.schemas import Evidence
from src.core.config import Settings
from src.core.logging import event, stage
from src.infrastructure.database.base import Sessions
from src.shared.errors import AppError
from src.shared.providers import Embedder


class Retrieval:
    def __init__(self, sessions: Sessions, embedder: Embedder, settings: Settings) -> None:
        self.sessions = sessions
        self.embedder = embedder
        self.space = Space.from_settings(settings)
        self.size = settings.chunk_size
        self.overlap = settings.chunk_overlap
        self.batch_size = settings.embedding_batch_size
        self.threshold = settings.retrieval_min_score
        self.limit = settings.retrieval_top_k

    async def check_space(self, workspace: UUID) -> None:
        async with self.sessions() as session:
            if await ChunkRepository(workspace, self.space).incompatible(session):
                raise RuntimeError(
                    "Incompatible ready documents. Restore the previous embedding settings or "
                    "stop the backend and run 'uv run python -m src.reindex' before restarting."
                )

    async def available(self, workspace: UUID) -> bool:
        async with self.sessions() as session:
            return await ChunkRepository(workspace, self.space).available(session)

    async def embed_query(self, query: str) -> list[float]:
        with stage("embedding.query", provider=self.space.provider, model=self.space.model):
            return await self.embedder.query(query)

    async def _statements(
        self,
        session: AsyncSession,
        repository: ChunkRepository,
        vector: list[float],
        query: str,
        anchors: list[Evidence],
        patterns: list[str],
    ) -> list[Evidence]:
        # Reranking places the first qualifying match for each report at the front.
        reports: dict[UUID, Evidence] = {}
        for hit in anchors[:MAX_REPORTS]:
            reports.setdefault(hit.document_id, hit)
        years = set(YEAR.findall(query))
        tables: dict[UUID, list[Evidence]] = {doc: [] for doc in reports}
        for hit in anchors:
            if hit.document_id not in tables or tables[hit.document_id]:
                continue
            if years and not years.intersection(YEAR.findall(hit.text)):
                continue
            if all(re.search(pattern, hit.text, re.I | re.M) for pattern in patterns):
                tables[hit.document_id].append(hit)

        # A single query per missing metric covers all reports with that gap.
        missing_count = 0
        for pattern in patterns:
            missing = {
                doc
                for doc, entries in tables.items()
                if not any(re.search(pattern, entry.text, re.I | re.M) for entry in entries)
            }
            if missing:
                rows = await repository.statement_matches(
                    session, vector, missing, pattern, patterns, years
                )
                missing_count += len(missing) - len(rows)
                for row in rows:
                    tables[row.document_id].append(row)

        # The column dates and scale often occupy the preceding chunk.
        statements = [entry for entries in tables.values() for entry in entries]
        nearby = await repository.neighbors(session, statements, vector)
        preceding = {(hit.document_id, hit.chunk_index + 1): hit for hit in nearby}
        priority: list[Evidence] = []
        for doc, anchor in reports.items():
            priority.append(anchor)
            for row in tables[doc]:
                if row.chunk_id != anchor.chunk_id:
                    priority.append(replace(row, support_for=anchor.chunk_id))
                header = preceding.get((doc, row.chunk_index))
                if header and header.page_start == row.page_start:
                    priority.append(replace(header, support_for=row.chunk_id))
        event(
            "retrieval.statements",
            reports=len(reports),
            metrics=len(patterns),
            tables=len(statements),
            missing=missing_count,
        )
        return priority

    async def search(
        self, workspace: UUID, vector: list[float], query: str, *, expanded: bool = False
    ) -> list[Evidence]:
        limit = self.limit * (2 if expanded else 1)
        repository = ChunkRepository(workspace, self.space)
        patterns = statement_patterns(query)
        with stage(
            "retrieval.search", limit=limit, threshold=self.threshold, expanded=expanded
        ) as stats:
            async with self.sessions() as session:
                semantic, lexical = await repository.candidates(
                    session, vector, query, self.threshold, 2 * limit
                )
                anchors = rerank(semantic, lexical, query, limit, diversify=bool(patterns))
                neighbor_limit = 6 if expanded else 3
                nearby = await repository.neighbors(session, anchors[:neighbor_limit], vector)
                priority = (
                    await self._statements(session, repository, vector, query, anchors, patterns)
                    if patterns and anchors
                    else []
                )
            unique: dict[UUID, Evidence] = {}
            for hit in priority + anchors + nearby:
                unique.setdefault(hit.chunk_id, hit)
            hits = list(unique.values())
            stats.update(
                semantic=len(semantic),
                lexical=len(lexical),
                matches=len(anchors),
                neighbors=sum(hit.neighbor for hit in hits),
            )
            for rank, hit in enumerate(hits, 1):
                event(
                    "retrieval.match",
                    level=logging.DEBUG,
                    rank=rank,
                    document_id=hit.document_id,
                    page=hit.page_start,
                    chunk_index=hit.chunk_index,
                    neighbor=hit.neighbor,
                    supporting=hit.support_for is not None,
                    score=round(hit.score, 5),
                )
            return hits

    async def reset(self, session: AsyncSession, workspace: UUID, document_id: UUID) -> None:
        await ChunkRepository(workspace, self.space).reset(session, document_id)

    async def index(self, workspace: UUID, document_id: UUID, filename: str, file: BinaryIO) -> int:
        repository = ChunkRepository(workspace, self.space)
        extractor = Extractor(self.size, self.overlap)
        passages = extractor.passages(file)
        count = 0
        batch_number = 0
        event("pdf.extraction.started", batch_size=self.batch_size)
        try:
            while True:
                with stage("pdf.extract", level=logging.DEBUG, chunks_stored=count) as stats:
                    try:
                        batch = await to_thread.run_sync(
                            lambda: list(islice(passages, self.batch_size))
                        )
                    finally:
                        stats.update(pages=extractor.page_count, page=extractor.current_page)
                    if not batch and not count:
                        raise AppError(
                            "OCR_REQUIRED",
                            "No text could be extracted. A searchable PDF is required.",
                        )
                if not batch:
                    break
                batch_number += 1
                with stage(
                    "embedding.batch",
                    provider=self.space.provider,
                    model=self.space.model,
                    batch=batch_number,
                    chunks=len(batch),
                    page_start=batch[0].page,
                    page_end=batch[-1].page,
                    chunks_stored=count,
                ):
                    vectors = await self.embedder.documents([p.text for p in batch], filename)
                with stage("chunks.write", batch=batch_number) as stats:
                    if not await self._write_batch(repository, document_id, batch, vectors, count):
                        stats["skipped"] = True
                        return 0  # Deletion won while this batch was in flight.
                    count += len(batch)
                    stats["chunks_stored"] = count
        finally:
            await to_thread.run_sync(passages.close)
        event(
            "pdf.extraction.completed",
            pages=extractor.page_count,
            chunks=count,
            batches=batch_number,
        )
        return extractor.page_count

    async def _write_batch(
        self,
        repository: ChunkRepository,
        document_id: UUID,
        batch: list[Passage],
        vectors: list[list[float]],
        offset: int,
    ) -> bool:
        async with self.sessions.begin() as session:
            if not await repository.lock_processing(session, document_id):
                return False
            for index, (passage, vector) in enumerate(zip(batch, vectors, strict=True), offset):
                session.add(
                    Chunk(
                        document_id=document_id,
                        chunk_index=index,
                        text=passage.text,
                        page_start=passage.page,
                        page_end=passage.page,
                        embedding=vector,
                        embedding_provider=self.space.provider,
                        embedding_model=self.space.model,
                        dimension=self.space.size,
                    )
                )
        return True
