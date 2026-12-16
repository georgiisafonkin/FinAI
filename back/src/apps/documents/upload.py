import hashlib
from collections.abc import AsyncGenerator
from dataclasses import dataclass
from typing import BinaryIO

from fastapi import Request
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from src.core.logging import event
from src.shared.errors import AppError


@dataclass(frozen=True)
class PdfUpload:
    filename: str
    size: int
    sha256: str
    file: BinaryIO


def invalid() -> AppError:
    return AppError("INVALID_UPLOAD", "Send exactly one nonempty PDF in the multipart file field.")


class PdfParser(MultiPartParser):
    """Count file bytes before Starlette writes them to the spooled temporary file."""

    def __init__(self, request: Request, limit: int) -> None:
        self.size = 0
        self.limit = limit
        self.digest = hashlib.sha256()
        self.complete = False
        super().__init__(request.headers, self.blocks(request), max_files=1, max_fields=0)

    async def blocks(self, request: Request) -> AsyncGenerator[bytes]:
        received = 0
        async for block in request.stream():
            for start in range(0, len(block), 65536):
                data = block[start : start + 65536]
                received += len(data)
                yield data
                if received - self.size > 65536:
                    raise invalid()

    def on_part_data(self, data: bytes, start: int, end: int) -> None:
        self.size += end - start
        if self.size > self.limit:
            raise AppError("FILE_TOO_LARGE", "The PDF exceeds the configured size limit.")
        self.digest.update(data[start:end])
        super().on_part_data(data, start, end)

    def on_end(self) -> None:
        self.complete = True


async def read_pdf(request: Request) -> AsyncGenerator[PdfUpload]:
    event("document.upload.started")
    if (
        request.headers.get("content-type", "").split(";")[0].strip().lower()
        != "multipart/form-data"
    ):
        raise AppError("UNSUPPORTED_FILE", "A multipart PDF upload is required.")
    parser = PdfParser(request, request.app.state.settings.document_max_size_mb * 1024 * 1024)
    try:
        form = await parser.parse()
    except (MultiPartException, ValueError):
        raise invalid() from None
    try:
        upload = form.get("file")
        if not parser.complete or not isinstance(upload, UploadFile) or not parser.size:
            raise invalid()
        filename = upload.filename or ""
        if len(filename) > 255 or any(ord(char) < 32 for char in filename):
            raise invalid()
        if (
            not filename.lower().endswith(".pdf")
            or (upload.content_type or "").lower() != "application/pdf"
            or await upload.read(5) != b"%PDF-"
        ):
            raise AppError(
                "UNSUPPORTED_FILE",
                "Use a .pdf filename, application/pdf media type and a valid PDF signature.",
            )
        await upload.seek(0)
        event("document.upload.validated", size_bytes=parser.size)
        yield PdfUpload(filename, parser.size, parser.digest.hexdigest(), upload.file)
    finally:
        await form.close()
