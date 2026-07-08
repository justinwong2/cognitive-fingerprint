from __future__ import annotations

from datetime import UTC, datetime

import psycopg
from psycopg.rows import dict_row

from app.db.dsn import to_psycopg_dsn
from app.notifications.caregivers import CaregiverMapping

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS caregiver_mappings (
    user_id TEXT PRIMARY KEY,
    caregiver_email TEXT NOT NULL,
    display_name TEXT NOT NULL,
    consent BOOLEAN NOT NULL DEFAULT FALSE,
    dashboard_url TEXT NOT NULL,
    caregiver_name TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL
);
ALTER TABLE caregiver_mappings
    ADD COLUMN IF NOT EXISTS caregiver_name TEXT NOT NULL DEFAULT '';
"""


class PostgresCaregiverDirectory:
    """Postgres-backed store for user->caregiver mappings and consent state."""

    def __init__(self, database_url: str) -> None:
        self._database_url = to_psycopg_dsn(database_url)
        self.ensure_schema()

    def ensure_schema(self) -> None:
        with psycopg.connect(self._database_url) as connection:
            connection.execute(SCHEMA_SQL)

    def get(self, user_id: str) -> CaregiverMapping | None:
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            row = connection.execute(
                """
                SELECT user_id, caregiver_email, display_name, consent,
                       dashboard_url, caregiver_name, created_at, updated_at
                FROM caregiver_mappings
                WHERE user_id = %s
                """,
                (user_id,),
            ).fetchone()

        if row is None:
            return None

        return CaregiverMapping(
            user_id=str(row["user_id"]),
            caregiver_email=str(row["caregiver_email"]),
            display_name=str(row["display_name"]),
            consent=bool(row["consent"]),
            dashboard_url=str(row["dashboard_url"]),
            caregiver_name=str(row["caregiver_name"] or ""),
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )

    def upsert(self, mapping: CaregiverMapping) -> CaregiverMapping:
        now = datetime.now(tz=UTC)
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            row = connection.execute(
                """
                INSERT INTO caregiver_mappings (
                    user_id, caregiver_email, display_name, consent,
                    dashboard_url, caregiver_name, created_at, updated_at
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (user_id) DO UPDATE
                SET caregiver_email = EXCLUDED.caregiver_email,
                    display_name = EXCLUDED.display_name,
                    consent = EXCLUDED.consent,
                    dashboard_url = EXCLUDED.dashboard_url,
                    caregiver_name = EXCLUDED.caregiver_name,
                    updated_at = EXCLUDED.updated_at
                RETURNING user_id, caregiver_email, display_name, consent,
                          dashboard_url, caregiver_name, created_at, updated_at
                """,
                (
                    mapping.user_id,
                    mapping.caregiver_email,
                    mapping.display_name,
                    mapping.consent,
                    mapping.dashboard_url,
                    mapping.caregiver_name,
                    now,
                    now,
                ),
            ).fetchone()

        assert row is not None  # RETURNING always yields a row on upsert
        return CaregiverMapping(
            user_id=str(row["user_id"]),
            caregiver_email=str(row["caregiver_email"]),
            display_name=str(row["display_name"]),
            consent=bool(row["consent"]),
            dashboard_url=str(row["dashboard_url"]),
            caregiver_name=str(row["caregiver_name"] or ""),
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )
