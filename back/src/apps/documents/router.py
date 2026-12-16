from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response

from src.apps.documents.schemas import BulkDelete, BulkResult, DocumentView
from src.apps.documents.services import DocumentService
from src.apps.documents.upload import PdfUpload, read_pdf
from src.shared.api import Page, Paging, errors
from src.shared.workspace import CurrentWorkspace

router = APIRouter(prefix="/documents", tags=["Documents"])


def documents(request: Request) -> DocumentService:
    service: DocumentService = request.app.state.documents
    return service


Service = Annotated[DocumentService, Depends(documents)]
UPLOAD = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "required": ["file"],
                    "additionalProperties": False,
                    "properties": {
                        "file": {
                            "type": "string",
                            "format": "binary",
                            "description": "One nonempty test PDF.",
                        }
                    },
                },
                "encoding": {"file": {"contentType": "application/pdf"}},
            }
        },
    }
}
upload_errors = errors(
    {
        409: "Duplicate PDF in this workspace.",
        413: "PDF exceeds the file limit.",
        415: "Unsupported filename, type or signature.",
    }
)
upload_errors[409]["content"] = {
    "application/json": {
        "example": {
            "error": {
                "code": "DOCUMENT_ALREADY_EXISTS",
                "message": "This file already exists in the workspace.",
                "details": {"document_id": "cb347201-e9d1-4de2-849e-3c32e4836f61"},
            }
        }
    }
}


@router.post(
    "",
    operation_id="uploadDocument",
    status_code=202,
    responses=upload_errors,
    openapi_extra=UPLOAD,
)
async def upload_document(
    workspace: CurrentWorkspace,
    service: Service,
    tasks: BackgroundTasks,
    upload: Annotated[PdfUpload, Depends(read_pdf, scope="function")],
) -> DocumentView:
    """Store a single PDF and queue indexing. Poll the document list for completion."""
    item = await service.upload(workspace, upload)
    tasks.add_task(service.index, item.id)
    return item


@router.get("", operation_id="listDocuments", responses=errors())
async def list_documents(
    workspace: CurrentWorkspace, service: Service, pagination: Paging
) -> Page[DocumentView]:
    """List all document states, newest uploads first, with IDs breaking ties."""
    return await service.list_documents(workspace, pagination)


@router.post(
    "/{document_id}/retry",
    operation_id="retryDocument",
    status_code=202,
    responses=errors({404: "Document not found.", 409: "Document is not failed."}),
)
async def retry_document(
    document_id: UUID, workspace: CurrentWorkspace, service: Service, tasks: BackgroundTasks
) -> DocumentView:
    """Queue a failed document again using its retained PDF."""
    item = await service.retry(workspace, document_id)
    tasks.add_task(service.index, item.id)
    return item


@router.delete(
    "/{document_id}",
    operation_id="deleteDocument",
    status_code=204,
    responses=errors({404: "Document not found."}),
)
async def delete_document(
    document_id: UUID, workspace: CurrentWorkspace, service: Service
) -> Response:
    """Remove the object, chunks and record. Preserve historical source snapshots."""
    await service.delete(workspace, document_id)
    return Response(status_code=204)


@router.post("/bulk-delete", operation_id="bulkDeleteDocuments", responses=errors())
async def bulk_delete_documents(
    body: BulkDelete, workspace: CurrentWorkspace, service: Service
) -> BulkResult:
    """Delete each requested document independently and report partial failures."""
    return await service.bulk_delete(workspace, body.document_ids)
