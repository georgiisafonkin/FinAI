import asyncio
import logging
from tempfile import TemporaryFile
from time import monotonic
from uuid import UUID, uuid4

from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from src.apps.documents.models import Document, Status, UploadIntent
from src.apps.documents.repositories import Documents
from src.apps.documents.schemas import BulkResult, DocumentView, Outcome
from src.apps.documents.upload import PdfUpload
from src.apps.retrieval.models import Space
from src.apps.retrieval.services import Retrieval
from src.core.logging import elapsed_ms, event, log_context, stage
from src.infrastructure.database.base import Sessions
from src.infrastructure.storage.minio import ObjectStore
from src.shared.api import Page, Pagination
from src.shared.errors import AppError, Details
from src.shared.workspace import get_current_workspace


async def queue_reindex(
    sessions: Sessions, workspace: UUID, space: Space, *, document_id: UUID | None = None
) -> int:
    async with sessions.begin() as session:
        return await Documents(session, workspace).queue_reindex(space, document_id=document_id)


def missing() -> AppError:
    return AppError("DOCUMENT_NOT_FOUND", "Document not found.")


def duplicate(document_id: UUID) -> AppError:
    return AppError(
        "DOCUMENT_ALREADY_EXISTS",
        "This file already exists in the workspace.",
        Details(document_id=document_id),
    )


class DocumentService:
    def __init__(
        self, sessions: Sessions, store: ObjectStore, retrieval: Retrieval, concurrency: int
    ) -> None:
        self.sessions = sessions
        self.store = store
        self.retrieval = retrieval
        self.slots = asyncio.Semaphore(concurrency)

    async def list_documents(self, workspace: UUID, pagination: Pagination) -> Page[DocumentView]:
        async with self.sessions() as session:
            rows, total = await Documents(session, workspace).page(pagination)
        return Page(
            items=[DocumentView.model_validate(row) for row in rows],
            total=total,
            limit=pagination.limit,
            offset=pagination.offset,
        )

    async def cleanup_upload(self, workspace: UUID, key: str) -> None:
        try:
            async with self.sessions.begin() as session:
                if not await Documents(session, workspace).has_intent(key):
                    return  # The document commit succeeded, even if its acknowledgement failed.
            await self.store.remove(key)
            async with self.sessions.begin() as session:
                await Documents(session, workspace).clear_intent(key)
            event("document.upload.cleanup.completed")
        except Exception as exc:
            event(
                "document.upload.cleanup.deferred", level=logging.WARNING, exc=exc, retry="startup"
            )

    async def upload(self, workspace: UUID, upload: PdfUpload) -> DocumentView:
        key = f"{workspace}/{uuid4()}.pdf"
        async with self.sessions.begin() as session:
            existing = await Documents(session, workspace).find_hash(upload.sha256)
            if existing:
                raise duplicate(existing)
            session.add(UploadIntent(workspace_id=workspace, object_key=key))
        try:
            with stage("storage.upload", size_bytes=upload.size):
                await self.store.put(key, upload.file, upload.size)
            item = Document(
                workspace_id=workspace,
                filename=upload.filename,
                object_key=key,
                content_type="application/pdf",
                size_bytes=upload.size,
                sha256=upload.sha256,
                status=Status.pending,
            )
            async with self.sessions.begin() as session:
                session.add(item)
                await Documents(session, workspace).clear_intent(key)
        except IntegrityError:
            await self.cleanup_upload(workspace, key)
            async with self.sessions() as session:
                existing = await Documents(session, workspace).find_hash(upload.sha256)
            if existing:
                raise duplicate(existing) from None
            raise
        except BaseException:
            await self.cleanup_upload(workspace, key)
            raise
        event("document.queued", document_id=item.id, trigger="upload")
        return DocumentView.model_validate(item)

    async def retry(self, workspace: UUID, document_id: UUID) -> DocumentView:
        async with self.sessions.begin() as session:
            repo = Documents(session, workspace)
            item = await repo.transition(document_id, Status.failed, Status.pending)
            if item is None:
                if not await repo.exists(document_id):
                    raise missing()
                raise AppError("NOT_FAILED", "Only failed documents can be retried.")
        event("document.queued", document_id=item.id, trigger="retry")
        return DocumentView.model_validate(item)

    async def delete(self, workspace: UUID, document_id: UUID) -> None:
        with log_context(document_id=document_id), stage("document.delete"):
            async with self.sessions.begin() as session:
                key = await Documents(session, workspace).mark_deleting(document_id)
                if key is None:
                    raise missing()
            with stage("storage.delete"):
                await self.store.remove(key)
            async with self.sessions.begin() as session:
                await Documents(session, workspace).remove(document_id)

    async def bulk_delete(self, workspace: UUID, ids: list[UUID]) -> BulkResult:
        items = []
        for document_id in ids:
            try:
                await self.delete(workspace, document_id)
            except AppError as exc:
                error = exc.error
            except (SQLAlchemyError, OSError, TimeoutError):
                error = AppError(
                    "DATABASE_ERROR", "Deletion could not be completed. Please retry."
                ).error
            else:
                items.append(Outcome(document_id=document_id, status="deleted", error=None))
                continue
            items.append(Outcome(document_id=document_id, status="failed", error=error))
        return BulkResult(items=items)

    async def index(self, document_id: UUID) -> None:
        workspace = get_current_workspace()
        queued = monotonic()
        with log_context(document_id=document_id, job_id=uuid4()):
            try:
                async with self.slots:
                    start = monotonic()
                    event("document.index.started", wait_ms=elapsed_ms(queued))
                    await self._process(workspace, document_id, start)
            except asyncio.CancelledError:
                event("document.index.cancelled", level=logging.WARNING, recovery="startup")
                raise
            except Exception as exc:
                event(
                    "document.index.interrupted",
                    level=logging.ERROR,
                    exc=exc,
                    duration_ms=elapsed_ms(queued),
                    recovery="startup",
                )

    async def _process(self, workspace: UUID, document_id: UUID, start: float) -> None:
        with stage("document.claim", level=logging.DEBUG):
            async with self.sessions.begin() as session:
                item = await Documents(session, workspace).transition(
                    document_id, Status.pending, Status.processing
                )
                if item is not None:
                    await self.retrieval.reset(session, workspace, document_id)
        if item is None:
            event("document.index.skipped", reason="not_pending")
            return

        failure = None
        pages = None
        try:
            with TemporaryFile(mode="w+b") as file:
                with stage("storage.download", size_bytes=item.size_bytes):
                    await self.store.fetch(item.object_key, file, item.size_bytes, item.sha256)
                pages = await self.retrieval.index(workspace, document_id, item.filename, file)
                if not pages:
                    event("document.index.skipped", reason="no_longer_processing")
                    return
        except AppError as exc:
            failure = exc
        except Exception as exc:
            event("document.processing.failed", level=logging.ERROR, exc=exc)
            failure = AppError("INDEXING_FAILED", "Indexing failed. Please retry.")

        target = Status.failed if failure else Status.ready
        with stage("document.finalize", level=logging.DEBUG, target=target):
            async with self.sessions.begin() as session:
                if failure:
                    await self.retrieval.reset(session, workspace, document_id)
                updated = await Documents(session, workspace).transition(
                    document_id, Status.processing, target, pages, failure
                )
        # Only announce a terminal status after the conditional update commits.
        if updated is None:
            event("document.index.skipped", reason="no_longer_processing")
        elif failure:
            event(
                "document.index.failed",
                level=logging.ERROR,
                exc=failure,
                status=target,
                duration_ms=elapsed_ms(start),
            )
        else:
            event(
                "document.index.completed",
                status=target,
                pages=pages,
                duration_ms=elapsed_ms(start),
            )

    async def recover(self) -> list[UUID]:
        workspace = get_current_workspace()
        async with self.sessions.begin() as session:
            repo = Documents(session, workspace)
            orphans = await repo.pending_uploads()
            work = await repo.recover()
        pending = [document_id for document_id, status in work if status == Status.pending]
        event(
            "document.recovery",
            pending=len(pending),
            deleting=len(work) - len(pending),
            orphan_uploads=len(orphans),
        )
        for key in orphans:
            await self.cleanup_upload(workspace, key)
        for document_id, status in work:
            if status == Status.deleting:
                try:
                    await self.delete(workspace, document_id)
                except AppError as exc:
                    event(
                        "document.delete.deferred",
                        level=logging.WARNING,
                        document_id=document_id,
                        exc=exc,
                    )
        return pending

    async def resume(self, ids: list[UUID]) -> None:
        for document_id in ids:
            event("document.queued", document_id=document_id, trigger="recovery")
            await self.index(document_id)
