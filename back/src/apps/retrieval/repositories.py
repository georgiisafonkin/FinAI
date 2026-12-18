from dataclasses import replace
from uuid import UUID

from sqlalchemy import Select, and_, case, delete, func, or_, select, text, tuple_
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.ext.asyncio import AsyncSession

from src.apps.documents.models import Document, Status
from src.apps.retrieval.models import KEYWORDS, Chunk, Space
from src.apps.retrieval.ranking import SEGMENT_TABLE, YEAR, keywords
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

    def _passages(self, vector: list[float]) -> Select[UUID, UUID, str, int, int, str, float, int]:
        # CASE protects cosine distance even if PostgreSQL reorders WHERE predicates.
        distance = case((self.compatible, Chunk.embedding.cosine_distance(vector)))
        return (
            select(
                Chunk.id,
                Chunk.document_id,
                Document.filename,
                Chunk.page_start,
                Chunk.page_end,
                Chunk.text,
                (1.0 - distance).label("similarity"),
                Chunk.chunk_index,
            )
            .join(Document)
            .where(self.scope, self.compatible)
        )

    async def candidates(
        self,
        session: AsyncSession,
        vector: list[float],
        query: str,
        threshold: float,
        limit: int,
        *,
        expanded: bool = False,
    ) -> tuple[list[Evidence], list[Evidence]]:
        passages = self._passages(vector)
        score = passages.selected_columns.similarity
        nearest = passages.where(score >= threshold).order_by(score.desc(), Chunk.id).limit(limit)
        semantic = [Evidence(*row) for row in await session.execute(nearest)]
        russian, english = keywords(query)
        if not (russian or english):
            return semantic, []

        terms = [
            func.to_tsquery(config, words)
            for config, words in (("russian", russian), ("english", english))
            if words
        ]
        tsquery = terms[0] if len(terms) == 1 else terms[0].op("||")(terms[1])
        # An independent lexical match must cover the entire query. On the
        # wider pass, require only topic words. Keep explicit years in both.
        focused = keywords(query, focused=True)
        eligible = score >= threshold
        if any(focused):
            required = focused if expanded else (russian, english)
            matches = [
                KEYWORDS.bool_op("@@")(func.to_tsquery(config, words.replace(" | ", " & ")))
                for config, words in zip(("russian", "english"), required, strict=True)
                if words
            ]
            years = set(YEAR.findall(query))
            if years:
                matches.append(
                    KEYWORDS.bool_op("@@")(func.to_tsquery("simple", " | ".join(sorted(years))))
                )
            eligible = or_(eligible, and_(*matches))
        ranked = (
            passages.where(eligible, KEYWORDS.bool_op("@@")(tsquery))
            .order_by(func.ts_rank(KEYWORDS, tsquery).desc(), score.desc(), Chunk.id)
            .limit(limit)
        )
        return semantic, [Evidence(*row) for row in await session.execute(ranked)]

    async def statement_matches(
        self,
        session: AsyncSession,
        vector: list[float],
        documents: set[UUID],
        row: str,
        patterns: list[str],
        query: str,
    ) -> list[Evidence]:
        """Find one supporting table per eligible report, preferring complete statements."""
        passages = self._passages(vector)
        coverage = [
            Chunk.text.regexp_match(pattern, flags="im")
            for pattern in patterns
            if pattern != SEGMENT_TABLE or row == SEGMENT_TABLE
        ]
        years = sorted(set(YEAR.findall(query)), reverse=True)[:2]
        # Years often live in the header above segment rows. Rank the business
        # labels before the year so a table from a different segment cannot win on dates alone.
        segment_ranks = [
            func.ts_rank(KEYWORDS, func.to_tsquery(language, terms)).desc()
            for language, terms in zip(("russian", "english"), keywords(query), strict=True)
            if row == SEGMENT_TABLE and terms
        ]
        # A statement of profit or loss usually contains both rows. Prefer it
        # over a reconciliation that starts from the same net income figure.
        statement = and_(
            Chunk.text.regexp_match(r"^(?:выручка|revenues?|net sales)[ \t]+\d", flags="im"),
            Chunk.text.regexp_match(r"^(?:чистая прибыль|net (?:income|profit))", flags="im"),
        )
        ranked = (
            passages.where(
                Chunk.document_id.in_(documents), Chunk.text.regexp_match(row, flags="im")
            )
            .ext(distinct_on(Chunk.document_id))
            .order_by(
                Chunk.document_id,
                *segment_ranks,
                *[Chunk.text.regexp_match(year).desc() for year in years],
                and_(*coverage).desc(),
                statement.desc(),
                Chunk.text.regexp_match(
                    r"^(?:процентные расходы|interest expense|operating expenses|операционные расходы)",
                    flags="im",
                ).desc(),
                passages.selected_columns.similarity.desc(),
                Chunk.id,
            )
        )
        return [Evidence(*entry) for entry in await session.execute(ranked)]

    async def neighbors(
        self,
        session: AsyncSession,
        anchors: list[Evidence],
        vector: list[float],
        *,
        headers: bool = False,
    ) -> list[Evidence]:
        # A table can have one chunk for dates and another for column years.
        offsets = (-1, -2) if headers else (-1, 1)
        positions = {
            (hit.document_id, hit.chunk_index + delta)
            for hit in anchors
            for delta in offsets
            if hit.chunk_index + delta >= 0
        }
        if not positions:
            return []
        query = self._passages(vector).where(
            tuple_(Chunk.document_id, Chunk.chunk_index).in_(list(positions))
        )
        found = {
            (row.document_id, row.chunk_index): replace(Evidence(*row), neighbor=True)
            for row in await session.execute(query)
        }
        page_limit = 0 if headers else 1
        neighbors: list[Evidence] = []
        for hit in anchors:
            for delta in offsets:
                key = (hit.document_id, hit.chunk_index + delta)
                if key in found and abs(found[key].page_start - hit.page_start) <= page_limit:
                    neighbors.append(found.pop(key))
        return neighbors
