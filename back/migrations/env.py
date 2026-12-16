import asyncio

from alembic import context
from sqlalchemy import Connection, pool
from sqlalchemy.ext.asyncio import create_async_engine

from src.apps.chats import models as chats  # noqa: F401
from src.apps.documents import models as documents  # noqa: F401
from src.apps.retrieval import models as retrieval  # noqa: F401
from src.core.config import DatabaseSettings
from src.infrastructure.database.base import Base

metadata = Base.metadata
url = DatabaseSettings().database_url


def run(connection: Connection | None = None) -> None:
    context.configure(
        connection=connection,
        url=url,
        target_metadata=metadata,
        literal_binds=connection is None,
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


async def online() -> None:
    engine = create_async_engine(url, poolclass=pool.NullPool, hide_parameters=True)
    try:
        async with engine.connect() as connection:
            await connection.run_sync(run)
    finally:
        await engine.dispose()


if context.is_offline_mode():
    run()
else:
    asyncio.run(online())
