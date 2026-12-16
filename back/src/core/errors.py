import logging
from time import monotonic
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError
from starlette.exceptions import HTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from src.core.logging import elapsed_ms, event, log_context
from src.shared.errors import AppError, Details, ErrorResponse, Issue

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


def response(scope: Scope, exc: AppError, status: int) -> JSONResponse:
    scope["error_code"] = exc.error.code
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
        method = scope["method"]
        if method not in {"GET", "POST", "DELETE", "OPTIONS", "HEAD", "PATCH", "PUT"}:
            method = "OTHER"
        with log_context(request_id=uuid4(), method=method):
            await self.handle(scope, receive, send)

    async def handle(self, scope: Scope, receive: Receive, send: Send) -> None:
        start = monotonic()
        status = 0

        async def track(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            await send(message)
            # FastAPI runs background tasks after the last body frame. Exclude
            # their runtime from HTTP latency but keep the same request ID.
            if message["type"] == "http.response.body" and not message.get("more_body"):
                # Included routers have a separate template with the full API prefix.
                route = scope.get("fastapi", {}).get("effective_route_context") or scope.get(
                    "route"
                )
                level = (
                    logging.ERROR
                    if status >= 500
                    else logging.WARNING
                    if status >= 400
                    else logging.INFO
                )
                event(
                    "http.request",
                    level=level,
                    route=getattr(route, "path_format", "unmatched"),
                    operation=getattr(route, "operation_id", None),
                    status=status,
                    duration_ms=elapsed_ms(start),
                    error_code=scope.get("error_code"),
                )

        try:
            await self.app(scope, receive, track)
        except Exception as exc:
            event("http.exception", level=logging.ERROR, exc=exc, response_started=bool(status))
            if not status:
                status = 503 if isinstance(exc, (SQLAlchemyError, OSError, TimeoutError)) else 500
                await response(
                    scope, AppError("SERVICE_ERROR", "The request could not be completed."), status
                )(scope, receive, track)


def install_handlers(app: FastAPI) -> None:
    app.add_middleware(SafeErrors)

    @app.exception_handler(AppError)
    async def domain(request: Request, exc: AppError) -> JSONResponse:
        return response(request.scope, exc, STATUS.get(exc.error.code, 500))

    @app.exception_handler(RequestValidationError)
    async def invalid(request: Request, exc: RequestValidationError) -> JSONResponse:
        issues = [Issue(location=list(err["loc"]), reason=err["type"]) for err in exc.errors()]
        return response(
            request.scope,
            AppError("VALIDATION_ERROR", "Invalid request.", Details(issues=issues)),
            422,
        )

    @app.exception_handler(HTTPException)
    async def http(request: Request, exc: HTTPException) -> JSONResponse:
        return response(
            request.scope,
            AppError("HTTP_ERROR", "The HTTP request could not be processed."),
            exc.status_code,
        )
