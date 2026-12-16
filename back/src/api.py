from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from src.apps.chats.router import router as chats_router
from src.apps.documents.router import router as documents_router

router = APIRouter(prefix="/api/v1")


class Health(BaseModel):
    status: Literal["ok"] = Field("ok", description="API process is running.", examples=["ok"])


@router.get("/health", tags=["Health"], operation_id="getHealth")
async def health() -> Health:
    """Check process liveness without calling external services."""
    return Health()


router.include_router(documents_router)
router.include_router(chats_router)
