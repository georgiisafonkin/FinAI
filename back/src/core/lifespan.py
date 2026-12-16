import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import AsyncExitStack, asynccontextmanager, suppress

from fastapi import FastAPI
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from src.apps.chats.services import ChatService
from src.apps.documents.services import DocumentService
from src.apps.rag.graph.workflow import RagService
from src.apps.retrieval.services import Retrieval
from src.core.config import Settings
from src.core.logging import configure_logging, event, stage
from src.infrastructure.embeddings.cloudru import CloudRuEmbeddings
from src.infrastructure.embeddings.gigachat import GigaChatEmbeddings
from src.infrastructure.embeddings.google import GoogleEmbeddings
from src.infrastructure.llm.gigachat import GigaChatGenerator
from src.infrastructure.llm.google import GoogleGenerator
from src.infrastructure.storage.minio import ObjectStore
from src.shared.workspace import get_current_workspace


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    try:
        settings = Settings()
    except ValidationError as exc:
        configure_logging("ERROR")
        for issue in exc.errors(include_input=False, include_context=False):
            event(
                "settings.invalid",
                level=logging.ERROR,
                field=issue["loc"][0] if issue["loc"] else "settings",
                rule=issue["type"],
            )
        raise
    configure_logging(settings.log_level)
    event(
        "application.starting",
        log_level=settings.log_level,
        indexing_concurrency=settings.indexing_concurrency,
    )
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
        with stage("storage.provision"):
            store = ObjectStore(settings)
            stack.callback(store.close)
            await store.provision()

        with stage(
            "providers.configure",
            llm_provider=settings.llm_provider,
            llm_model=settings.llm_model,
            embedding_provider=settings.embedding_provider,
            embedding_model=settings.embedding_model,
            dimension=settings.embedding_dimension,
        ):
            # Personal GigaChat accounts share one concurrent request across both APIs.
            gigachat_slot = asyncio.Lock()
            embedder: GigaChatEmbeddings | CloudRuEmbeddings | GoogleEmbeddings
            if settings.embedding_provider == "gigachat":
                embedder = GigaChatEmbeddings(settings, gigachat_slot)
            elif settings.embedding_provider == "cloudru":
                embedder = CloudRuEmbeddings(settings)
            else:
                embedder = GoogleEmbeddings(settings)
            stack.push_async_callback(embedder.close)
            generator = (
                GigaChatGenerator(settings, gigachat_slot)
                if settings.llm_provider == "gigachat"
                else GoogleGenerator(settings)
            )
            stack.push_async_callback(generator.close)

        retrieval = Retrieval(sessions, embedder, settings)
        with stage("database.check_index"):
            await retrieval.check_space(get_current_workspace())
        documents = DocumentService(sessions, store, retrieval, settings.indexing_concurrency)
        app.state.documents = documents
        rag = RagService(retrieval, generator, settings.rag_max_context_tokens)
        app.state.chats = ChatService(sessions, rag, settings.chat_history_limit)
        with stage("application.recovery"):
            pending = await documents.recover()
        recovery = asyncio.create_task(documents.resume(pending))
        event("application.ready")
        try:
            yield
        finally:
            event("application.stopping")
            recovery.cancel()
            with suppress(asyncio.CancelledError):
                await recovery
    event("application.stopped")
