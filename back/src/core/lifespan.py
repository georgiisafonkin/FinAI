import asyncio
from collections.abc import AsyncIterator
from contextlib import AsyncExitStack, asynccontextmanager, suppress

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from src.apps.chats.services import ChatService
from src.apps.documents.services import DocumentService
from src.apps.rag.graph.workflow import RagService
from src.apps.retrieval.services import Retrieval
from src.core.config import Settings
from src.core.logging import configure_logging
from src.infrastructure.embeddings.gigachat import GigaChatEmbeddings
from src.infrastructure.embeddings.google import GoogleEmbeddings
from src.infrastructure.llm.gigachat import GigaChatGenerator
from src.infrastructure.llm.google import GoogleGenerator
from src.infrastructure.storage.minio import ObjectStore
from src.shared.workspace import get_current_workspace


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = Settings()
    configure_logging(settings.log_level)
    app.state.settings = settings
    async with AsyncExitStack() as stack:
        engine = create_async_engine(
            settings.database_url,
            pool_pre_ping=True,
            pool_size=3,
            max_overflow=2,
            hide_parameters=True,
            connect_args={"server_settings": {"timezone": "UTC"}},
        )
        stack.push_async_callback(engine.dispose)
        sessions = async_sessionmaker(engine, expire_on_commit=False)
        store = ObjectStore(settings)
        stack.callback(store.close)
        await store.provision()

        # Personal GigaChat accounts share one concurrent request across both APIs.
        gigachat_slot = asyncio.Lock()
        embedder = (
            GigaChatEmbeddings(settings, gigachat_slot)
            if settings.embedding_provider == "gigachat"
            else GoogleEmbeddings(settings)
        )
        stack.push_async_callback(embedder.close)
        generator = (
            GigaChatGenerator(settings, gigachat_slot)
            if settings.llm_provider == "gigachat"
            else GoogleGenerator(settings)
        )
        stack.push_async_callback(generator.close)

        retrieval = Retrieval(sessions, embedder, settings)
        await retrieval.check_space(get_current_workspace())
        documents = DocumentService(sessions, store, retrieval, settings.indexing_concurrency)
        app.state.documents = documents
        rag = RagService(retrieval, generator, settings.rag_max_context_tokens)
        app.state.chats = ChatService(sessions, rag, settings.chat_history_limit)
        pending = await documents.recover()
        recovery = asyncio.create_task(documents.resume(pending))
        try:
            yield
        finally:
            recovery.cancel()
            with suppress(asyncio.CancelledError):
                await recovery
