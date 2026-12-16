from typing import LiteralString
from uuid import UUID

from pydantic import BaseModel, Field


class Issue(BaseModel):
    location: list[str | int] = Field(description="Field path in the request.")
    reason: str = Field(description="Validation rule that failed.")


class Details(BaseModel):
    document_id: UUID | None = Field(
        None,
        exclude_if=lambda v: v is None,
        description="Existing document for a duplicate upload.",
    )
    issues: list[Issue] | None = Field(
        None,
        exclude_if=lambda v: v is None,
        description="Request validation problems without input values.",
    )


class Error(BaseModel):
    code: str = Field(description="Stable machine-readable error identifier.")
    message: str = Field(description="Safe English summary.")
    details: Details = Field(description="Additional context, empty when unavailable.")


class ErrorResponse(BaseModel):
    error: Error = Field(description="Failure information.")


class AppError(Exception):
    def __init__(
        self,
        code: str,
        message: str,
        details: Details | None = None,
        *,
        reason: LiteralString | None = None,
    ) -> None:
        super().__init__(code)
        self.reason = reason
        self.error = Error(code=code, message=message, details=details or Details())


class ProviderError(AppError):
    def __init__(self, reason: LiteralString | None = None) -> None:
        super().__init__(
            "PROVIDER_ERROR",
            "The model request failed or returned an invalid result.",
            reason=reason,
        )


class StorageError(AppError):
    def __init__(self, reason: LiteralString | None = None) -> None:
        super().__init__(
            "STORAGE_ERROR", "Object storage is unavailable. Please retry.", reason=reason
        )
