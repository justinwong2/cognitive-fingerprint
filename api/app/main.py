from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app import __version__
from app.routes import demo as demo_routes
from app.routes import ingestion as ingestion_routes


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

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content={
                "error": {
                    "code": "validation_error",
                    "message": "The request could not be processed.",
                    "request_id": request.headers.get("x-request-id", ""),
                }
            },
        )

    app.include_router(ingestion_routes.router)
    app.include_router(demo_routes.router)

    return app


app = create_app()
