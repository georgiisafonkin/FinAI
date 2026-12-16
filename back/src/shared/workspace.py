from typing import Annotated
from uuid import UUID

from fastapi import Depends


def get_current_workspace() -> UUID:
    """Single server-selected workspace provisioned by the initial migration."""
    return UUID("00000000-0000-4000-8000-000000000001")


CurrentWorkspace = Annotated[UUID, Depends(get_current_workspace)]
