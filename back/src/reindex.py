"""Queue incompatible ready documents or refresh one PDF at the next startup."""

import argparse
import asyncio
from uuid import UUID

from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from src.apps.documents.services import queue_reindex
from src.apps.retrieval.models import Space
from src.core.config import Settings
from src.shared.workspace import get_current_workspace


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--document-id",
        type=UUID,
        help="Rebuild only this ready PDF, even if its embeddings are compatible.",
    )
    args = parser.parse_args()
    settings = Settings()
    engine = create_async_engine(settings.database_url, hide_parameters=True)
    try:
        count = await queue_reindex(
            async_sessionmaker(engine),
            get_current_workspace(),
            Space.from_settings(settings),
            document_id=args.document_id,
        )
        print(f"Queued {count} document(s) for reindexing at startup.")
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
