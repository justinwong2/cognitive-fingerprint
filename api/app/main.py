from fastapi import FastAPI

from app import __version__
from app.routes import demo as demo_routes


def create_app() -> FastAPI:
    app = FastAPI(
        title="Cognitive Fingerprint API",
        version=__version__,
        summary="Aggregate ingestion and early-signal drift API.",
    )

    @app.get("/health", tags=["operations"])
    def health() -> dict[str, str]:
        return {
            "status": "ok",
            "service": "cognitive-fingerprint-api",
            "version": __version__,
        }

    app.include_router(demo_routes.router)

    return app


app = create_app()
