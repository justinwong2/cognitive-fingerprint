from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.exceptions import RequestValidationError

from app import __version__
from app.api_errors import http_exception_handler, validation_exception_handler
from app.config import Settings
from app.db.models import Base
from app.db.session import create_database
from app.routes.auth import router as auth_router
from app.routes.caregiver import router as caregiver_router
from app.routes.caregivers import router as caregivers_router
from app.routes.daily_features import router as daily_features_router
from app.routes.dashboard import router as dashboard_router
from app.routes.demo import router as demo_router
from app.routes.self_status import router as self_status_router


def create_app(settings: Settings | None = None) -> FastAPI:
    resolved_settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.settings = resolved_settings
        app.state.database = None

        if resolved_settings.database_url:
            database = create_database(resolved_settings.database_url)
            Base.metadata.create_all(database.engine)
            app.state.database = database

        try:
            yield
        finally:
            database = app.state.database
            if database is not None:
                database.close()

    app = FastAPI(
        title="Cognitive Fingerprint API",
        version=__version__,
        summary="Aggregate ingestion and early-signal drift API.",
        lifespan=lifespan,
    )
    app.add_exception_handler(HTTPException, http_exception_handler)
    app.add_exception_handler(RequestValidationError, validation_exception_handler)

    @app.get("/health", tags=["operations"])
    def health() -> dict[str, str]:
        return {
            "status": "ok",
            "service": "cognitive-fingerprint-api",
            "version": __version__,
        }

    app.include_router(daily_features_router)
    app.include_router(auth_router)
    app.include_router(caregivers_router)
    app.include_router(demo_router)
    app.include_router(self_status_router)
    app.include_router(caregiver_router)
    app.include_router(dashboard_router)

    return app


app = create_app()
