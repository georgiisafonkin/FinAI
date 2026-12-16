from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response

from src.apps.chats.schemas import ChatView, CreateChat, MessageView, Question
from src.apps.chats.services import ChatService
from src.shared.api import Page, Paging, errors
from src.shared.workspace import CurrentWorkspace

router = APIRouter(prefix="/chats", tags=["Chats"])


def chats(request: Request) -> ChatService:
    service: ChatService = request.app.state.chats
    return service


Service = Annotated[ChatService, Depends(chats)]


@router.post("", operation_id="createChat", status_code=201, responses=errors())
async def create_chat(body: CreateChat, workspace: CurrentWorkspace, service: Service) -> ChatView:
    """Create an independent conversation with a user-supplied title."""
    return await service.create(workspace, body.title)


@router.get("", operation_id="listChats", responses=errors())
async def list_chats(
    workspace: CurrentWorkspace, service: Service, pagination: Paging
) -> Page[ChatView]:
    """List conversations by most recent activity first, breaking ties by ID."""
    return await service.list_chats(workspace, pagination)


@router.delete(
    "/{chat_id}",
    operation_id="deleteChat",
    status_code=204,
    responses=errors({404: "Chat not found."}),
)
async def delete_chat(chat_id: UUID, workspace: CurrentWorkspace, service: Service) -> Response:
    """Delete a conversation and its messages while preserving workspace documents."""
    await service.delete(workspace, chat_id)
    return Response(status_code=204)


@router.get(
    "/{chat_id}/messages", operation_id="listMessages", responses=errors({404: "Chat not found."})
)
async def list_messages(
    chat_id: UUID, workspace: CurrentWorkspace, service: Service, pagination: Paging
) -> Page[MessageView]:
    """Return messages in chronological turn order, including historical citations."""
    return await service.messages(workspace, chat_id, pagination)


@router.post(
    "/{chat_id}/messages",
    operation_id="sendMessage",
    status_code=201,
    responses=errors(
        {
            404: "Chat not found.",
            409: "Evidence changed during generation.",
            502: "Model call failed. The turn was not saved.",
        }
    ),
)
async def send_message(
    chat_id: UUID, body: Question, workspace: CurrentWorkspace, service: Service
) -> MessageView:
    """Save the complete turn and return the assistant response. Abstentions have no sources."""
    return await service.ask(workspace, chat_id, body.content)
