from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from src.api import router
from src.core.config import OriginSettings
from src.core.errors import install_handlers
from src.core.lifespan import lifespan


def create_app() -> FastAPI:
    app = FastAPI(
        title="FinAI",
        version="1.0.0",
        lifespan=lifespan,
        description="Ask questions about indexed test PDFs in one shared workspace.",
    )
    install_handlers(app)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=OriginSettings().allowed_origins,
        allow_methods=["GET", "POST", "DELETE"],
        allow_headers=["Content-Type"],
    )
    app.include_router(router)
    return app


app = create_app()
