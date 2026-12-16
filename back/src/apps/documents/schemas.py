from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from src.apps.documents.models import Status
from src.shared.errors import Error


class DocumentView(BaseModel):
    model_config = ConfigDict(
        from_attributes=True,
        json_schema_extra={
            "examples": [
                {
                    "id": "cb347201-e9d1-4de2-849e-3c32e4836f61",
                    "filename": "report-2025.pdf",
                    "content_type": "application/pdf",
                    "size_bytes": 8421,
                    "page_count": None,
                    "status": "pending",
                    "failure_code": None,
                    "failure_message": None,
                    "created_at": "2026-01-12T09:10:00Z",
                    "updated_at": "2026-01-12T09:10:00Z",
                }
            ]
        },
    )
    id: UUID = Field(description="Server-assigned document identifier.")
    filename: str = Field(description="Original display name.")
    content_type: str = Field(description="Verified PDF media type.")
    size_bytes: int = Field(description="Uploaded PDF size in bytes.")
    page_count: int | None = Field(
        description="Number of original pages after successful indexing."
    )
    status: Status = Field(description="Only ready documents are searchable.")
    failure_code: str | None = Field(description="Stable indexing failure code, if any.")
    failure_message: str | None = Field(description="Safe indexing failure summary, if any.")
    created_at: datetime = Field(description="UTC upload timestamp.")
    updated_at: datetime = Field(description="UTC time of the latest state change.")


class BulkDelete(BaseModel):
    model_config = ConfigDict(extra="forbid")
    document_ids: list[UUID] = Field(
        min_length=1,
        description="Distinct documents to delete in order.",
        examples=[["cb347201-e9d1-4de2-849e-3c32e4836f61"]],
        json_schema_extra={"uniqueItems": True},
    )

    @field_validator("document_ids")
    @classmethod
    def distinct(cls, ids: list[UUID]) -> list[UUID]:
        if len(set(ids)) != len(ids):
            raise ValueError("Document IDs must be unique.")
        return ids


class Outcome(BaseModel):
    document_id: UUID = Field(description="Requested document.")
    status: Literal["deleted", "failed"] = Field(description="Individual deletion outcome.")
    error: Error | None = Field(description="Safe failure details or null after success.")


class BulkResult(BaseModel):
    items: list[Outcome] = Field(description="One outcome per requested ID in input order.")
