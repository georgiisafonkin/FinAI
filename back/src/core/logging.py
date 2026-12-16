"""Application events contain identifiers and measurements only, never raw exceptions."""

import asyncio
import json
import logging
import math
import ssl
import sys
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import UTC, datetime
from time import monotonic
from typing import LiteralString
from uuid import UUID

from httpx import HTTPStatusError, TimeoutException
from sqlalchemy.exc import SQLAlchemyError

from src.shared.errors import AppError, ProviderError

type Field = str | int | float | UUID | None
type Fields = dict[str, Field]

logger = logging.getLogger("src")
_context: ContextVar[Fields] = ContextVar("log_context")


def elapsed_ms(start: float) -> float:
    return round((monotonic() - start) * 1000, 2)


@contextmanager
def log_context(**fields: Field) -> Iterator[None]:
    """Bind identifiers to this task, including its background work and worker threads."""
    token = _context.set({**_context.get({}), **fields})
    try:
        yield
    finally:
        _context.reset(token)


def failure_fields(exc: Exception) -> Fields:
    # Provider and storage adapters suppress exception messages, which may contain
    # credentials or payloads. Inspect only types and known, bounded status values.
    fields: Fields = {"error_type": type(exc).__name__}
    if isinstance(exc, AppError):
        fields["error_code"] = exc.error.code
        if exc.reason:
            fields["reason"] = exc.reason
    elif isinstance(exc, SQLAlchemyError):
        fields["error_code"] = "DATABASE_ERROR"

    cause: BaseException | None = exc
    for _ in range(6):
        if cause is None:
            break
        if cause is not exc:
            fields["cause_type"] = type(cause).__name__
        if isinstance(cause, ssl.SSLError):
            fields["reason"] = "tls_error"
            break
        if isinstance(cause, (TimeoutError, TimeoutException)):
            fields["reason"] = "timeout"
            break
        code = getattr(cause, "code", None)
        status = (
            cause.response.status_code
            if isinstance(cause, HTTPStatusError)
            else getattr(cause, "status_code", None)
        )
        if isinstance(code, str) and code in {
            "NoSuchKey",
            "NoSuchBucket",
            "AccessDenied",
            "InvalidAccessKeyId",
            "SignatureDoesNotMatch",
        }:
            fields["reason"] = code
            break
        if isinstance(exc, ProviderError):
            status = status if isinstance(status, int) else code
            if isinstance(status, int) and 400 <= status <= 599:
                fields["upstream_status"] = status
                fields["reason"] = {
                    400: "invalid_request",
                    401: "authentication_failed",
                    402: "payment_required",
                    403: "access_denied",
                    404: "not_found",
                    413: "input_too_large",
                    422: "invalid_input",
                    429: "rate_limited",
                }.get(status, "upstream_error")
                break
        cause = cause.__cause__ or cause.__context__
    return fields


def event(
    name: LiteralString, *, level: int = logging.INFO, exc: Exception | None = None, **fields: Field
) -> None:
    if not logger.isEnabledFor(level):
        return
    record: Fields = {
        "timestamp": datetime.now(UTC).isoformat(timespec="milliseconds"),
        "level": logging.getLevelName(level),
        "event": name,
        **_context.get({}),
        **(failure_fields(exc) if exc else {}),
        **fields,
    }
    # Never fall back to repr()/str() on arbitrary application or SDK objects.
    safe = {
        k: str(v) if isinstance(v, UUID) else v
        for k, v in record.items()
        if isinstance(v, (str, int, UUID)) or (isinstance(v, float) and math.isfinite(v))
    }
    logger.log(level, json.dumps(safe, separators=(",", ":")))


@contextmanager
def stage(name: LiteralString, *, level: int = logging.INFO, **fields: Field) -> Iterator[Fields]:
    """Time one operation. Report failures even when progress is DEBUG only."""
    start = monotonic()
    with log_context(stage=name, **fields):
        event(f"{name}.started", level=level)
        result: Fields = {}
        try:
            yield result
        except asyncio.CancelledError:
            event(f"{name}.cancelled", level=logging.WARNING, duration_ms=elapsed_ms(start))
            raise
        except Exception as exc:
            event(
                f"{name}.failed",
                level=logging.ERROR,
                exc=exc,
                duration_ms=elapsed_ms(start),
                **result,
            )
            raise
        else:
            event(
                f"{name}.completed", level=level, exc=None, duration_ms=elapsed_ms(start), **result
            )


class _RetryHandler(logging.Handler):
    def emit(self, record: logging.LogRecord) -> None:
        # Never render SDK records. The last retry argument contains the raw exception.
        args = record.args
        if (
            record.name == "gigachat.retry"
            and isinstance(record.msg, str)
            and record.msg.startswith("Retry ")
            and isinstance(args, tuple)
            and len(args) == 4
        ):
            attempt, limit, delay, _ = args
            if isinstance(attempt, int) and isinstance(limit, int) and isinstance(delay, float):
                event(
                    "provider.retry",
                    level=logging.WARNING,
                    provider="gigachat",
                    retry=attempt,
                    max_retries=limit,
                    delay_ms=round(delay * 1000, 2),
                )
        elif (
            record.name == "gigachat.authentication"
            and record.msg == "Authentication failed (401), resetting token and retrying"
        ):
            event("provider.retry", level=logging.WARNING, provider="gigachat", upstream_status=401)


def configure_logging(level: str) -> None:
    logger.handlers = [logging.StreamHandler(sys.stdout)]
    logger.propagate = False
    logger.setLevel(level)
    # Third-party exceptions and request logs can include payloads and credentials.
    for name in (
        "httpx",
        "httpcore",
        "gigachat",
        "google",
        "langchain",
        "langchain_core",
        "langsmith",
        "langchain_google_genai",
        "langgraph",
        "urllib3",
        "pdfminer",
        "python_multipart",
        "sqlalchemy",
        "uvicorn.access",
    ):
        external = logging.getLogger(name)
        external.handlers = [logging.NullHandler()]
        external.propagate = False
    for name in ("gigachat.retry", "gigachat.authentication"):
        retries = logging.getLogger(name)
        retries.handlers = [_RetryHandler()]
        retries.setLevel(logging.DEBUG)
        retries.propagate = False
