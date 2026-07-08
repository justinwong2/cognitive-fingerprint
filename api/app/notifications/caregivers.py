from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import UTC, datetime
from functools import lru_cache
from threading import Lock
from typing import Protocol

from app.config import Settings


@dataclass(frozen=True)
class CaregiverMapping:
    """Resolves a pseudonymous user to the caregiver who may receive Tier 2 alerts.

    ``consent`` gates real delivery: a Tier 2 alert must never be sent unless the
    monitored person has opted in to caregiver notifications. ``display_name`` is the
    plain, caregiver-facing name of the monitored person used in the email copy
    (e.g. "Mum"); it is not a raw account identifier. ``caregiver_name`` is the
    caregiver's own name, shown as the "viewing as" label on the shared dashboard;
    it may be empty, in which case the view falls back to the caregiver email's local
    part.
    """

    user_id: str
    caregiver_email: str
    display_name: str
    consent: bool
    dashboard_url: str
    caregiver_name: str = ""
    created_at: datetime | None = None
    updated_at: datetime | None = None


class CaregiverDirectory(Protocol):
    def get(self, user_id: str) -> CaregiverMapping | None: ...

    def upsert(self, mapping: CaregiverMapping) -> CaregiverMapping: ...


class InMemoryCaregiverDirectory:
    """Process-local caregiver directory for local runs and tests."""

    def __init__(self) -> None:
        self._rows: dict[str, CaregiverMapping] = {}
        self._lock = Lock()

    def get(self, user_id: str) -> CaregiverMapping | None:
        with self._lock:
            return self._rows.get(user_id)

    def upsert(self, mapping: CaregiverMapping) -> CaregiverMapping:
        now = datetime.now(tz=UTC)
        with self._lock:
            existing = self._rows.get(mapping.user_id)
            created_at = existing.created_at if existing and existing.created_at else now
            stored = replace(mapping, created_at=created_at, updated_at=now)
            self._rows[mapping.user_id] = stored
            return stored


_default_caregiver_directory = InMemoryCaregiverDirectory()


@lru_cache(maxsize=8)
def _get_postgres_caregiver_directory(database_url: str) -> CaregiverDirectory:
    from app.db.caregivers import PostgresCaregiverDirectory

    return PostgresCaregiverDirectory(database_url)


def get_caregiver_directory(settings: Settings | None = None) -> CaregiverDirectory:
    if settings is not None and settings.database_url:
        return _get_postgres_caregiver_directory(settings.database_url)
    return _default_caregiver_directory
