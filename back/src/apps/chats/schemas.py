from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

CHAT_ID = "a6d1af24-e036-49ca-91bd-1ae2fca0d106"


def nonblank(text: str) -> str:
    if not text.strip() or "\x00" in text:
        raise ValueError("A nonblank value without null characters is required.")
    return text


class CreateChat(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: Annotated[str, AfterValidator(nonblank)] = Field(
        min_length=1,
        max_length=200,
        description="User-supplied nonblank chat title.",
        examples=["Annual results"],
    )


class ChatView(BaseModel):
    model_config = ConfigDict(
        from_attributes=True,
        json_schema_extra={
            "examples": [
                {
                    "id": CHAT_ID,
                    "title": "Annual results",
                    "created_at": "2026-01-12T09:00:00Z",
                    "updated_at": "2026-01-12T09:15:00Z",
                }
            ]
        },
    )
    id: UUID = Field(description="Server-assigned chat identifier.")
    title: str = Field(description="Original user-supplied title.")
    created_at: datetime = Field(description="UTC creation timestamp.")
    updated_at: datetime = Field(description="UTC time of creation or the latest completed turn.")


class Question(BaseModel):
    model_config = ConfigDict(extra="forbid")
    content: Annotated[str, AfterValidator(nonblank)] = Field(
        min_length=1,
        max_length=4000,
        description="Nonblank question in English or Russian.",
        examples=["What was revenue in 2025?"],
    )


class Source(BaseModel):
    document_id: UUID = Field(description="Immutable original document ID.")
    filename: str = Field(description="Filename at the time of the answer.")
    pages: list[int] = Field(description="Sorted unique one-based PDF pages.")
    is_deleted: bool = Field(description="True when the original document has been hard-deleted.")


class MessageView(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "id": "80cc9ad1-efd1-49f6-a2d3-46736d21203d",
                    "chat_id": CHAT_ID,
                    "role": "assistant",
                    "content": "The report lists 2025 revenue of RUB 150 million.",
                    "sources": [
                        {
                            "document_id": "cb347201-e9d1-4de2-849e-3c32e4836f61",
                            "filename": "report-2025-ru.pdf",
                            "pages": [12, 13],
                            "is_deleted": False,
                        }
                    ],
                    "created_at": "2026-01-12T09:15:00Z",
                }
            ]
        }
    )
    id: UUID = Field(description="Persisted message identifier.")
    chat_id: UUID = Field(description="Conversation owning this message.")
    role: Literal["user", "assistant"] = Field(description="Message author.")
    content: str = Field(description="Original question or plain-text answer.")
    sources: list[Source] = Field(
        description="Cited documents, empty for questions and abstentions."
    )
    created_at: datetime = Field(description="UTC time the turn was saved.")
