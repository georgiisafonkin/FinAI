import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError
from starlette.exceptions import HTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from src.shared.errors import AppError, Details, ErrorResponse, Issue

logger = logging.getLogger(__name__)
STATUS = {
    "DOCUMENT_NOT_FOUND": 404,
    "CHAT_NOT_FOUND": 404,
    "DOCUMENT_ALREADY_EXISTS": 409,
    "NOT_FAILED": 409,
    "DOCUMENT_CHANGED": 409,
    "FILE_TOO_LARGE": 413,
    "UNSUPPORTED_FILE": 415,
    "INVALID_UPLOAD": 422,
    "PROVIDER_ERROR": 502,
    "STORAGE_ERROR": 503,
    "DATABASE_ERROR": 503,
}


def response(exc: AppError, status: int) -> JSONResponse:
    return JSONResponse(
        ErrorResponse(error=exc.error).model_dump(mode="json", exclude_none=True),
        status_code=status,
    )


class SafeErrors:
    """Handle unexpected exceptions before the server can log sensitive tracebacks."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = False

        async def track(message: Message) -> None:
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, receive, track)
        except Exception as exc:
            logger.error("Request failed (%s).", type(exc).__name__)
            if not started:
                status = 503 if isinstance(exc, (SQLAlchemyError, OSError, TimeoutError)) else 500
                await response(
                    AppError("SERVICE_ERROR", "The request could not be completed."), status
                )(scope, receive, send)


def install_handlers(app: FastAPI) -> None:
    app.add_middleware(SafeErrors)

    @app.exception_handler(AppError)
    async def domain(_: Request, exc: AppError) -> JSONResponse:
        return response(exc, STATUS.get(exc.error.code, 500))

    @app.exception_handler(RequestValidationError)
    async def invalid(_: Request, exc: RequestValidationError) -> JSONResponse:
        issues = [Issue(location=list(err["loc"]), reason=err["type"]) for err in exc.errors()]
        return response(
            AppError("VALIDATION_ERROR", "Invalid request.", Details(issues=issues)), 422
        )

    @app.exception_handler(HTTPException)
    async def http(_: Request, exc: HTTPException) -> JSONResponse:
        return response(
            AppError("HTTP_ERROR", "The HTTP request could not be processed."), exc.status_code
        )
