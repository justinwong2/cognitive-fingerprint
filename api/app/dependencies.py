from __future__ import annotations

from collections.abc import Generator
from typing import Annotated

from fastapi import Depends, Header, Request, status
from sqlalchemy.orm import Session

from app.api_errors import api_error
from app.config import Settings
from app.db.session import Database


def get_settings(request: Request) -> Settings:
    settings = getattr(request.app.state, "settings", None)
    if not isinstance(settings, Settings):
        raise api_error(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "service_unavailable",
            "The service is not ready.",
        )
    return settings


def require_ingestion_auth(
    settings: Annotated[Settings, Depends(get_settings)],
    authorization: Annotated[str | None, Header()] = None,
) -> None:
    expected_secret = settings.ingestion_auth_secret
    if not expected_secret:
        raise api_error(
            status.HTTP_401_UNAUTHORIZED,
            "unauthorized",
            "A valid ingestion credential is required.",
        )

    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or token != expected_secret:
        raise api_error(
            status.HTTP_401_UNAUTHORIZED,
            "unauthorized",
            "A valid ingestion credential is required.",
        )


def get_database(request: Request) -> Database:
    database = getattr(request.app.state, "database", None)
    if not isinstance(database, Database):
        raise api_error(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "service_unavailable",
            "Database storage is not configured.",
        )
    return database


def get_db_session(database: Annotated[Database, Depends(get_database)]) -> Generator[Session]:
    with database.session_factory() as session:
        yield session
