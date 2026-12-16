"""Queue incompatible ready documents for the next single-process startup."""

import asyncio

from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from src.apps.documents.services import queue_reindex
from src.apps.retrieval.models import Space
from src.core.config import Settings
from src.shared.workspace import get_current_workspace


async def main() -> None:
    settings = Settings()
    engine = create_async_engine(settings.database_url, hide_parameters=True)
    try:
        count = await queue_reindex(
            async_sessionmaker(engine), get_current_workspace(), Space.from_settings(settings)
        )
        print(f"Queued {count} document(s) for reindexing at startup.")
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
