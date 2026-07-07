from __future__ import annotations

from datetime import UTC, datetime

import psycopg
from psycopg.rows import dict_row

from app.db.dsn import to_psycopg_dsn
from app.notifications.caregiver_access import CaregiverAccessToken

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS caregiver_access_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ix_caregiver_access_tokens_user_id
    ON caregiver_access_tokens (user_id);
"""


class PostgresCaregiverAccessStore:
    """Postgres-backed store for caregiver magic-link access tokens (hashed at rest)."""

    def __init__(self, database_url: str) -> None:
        self._database_url = to_psycopg_dsn(database_url)
        self.ensure_schema()

    def ensure_schema(self) -> None:
        with psycopg.connect(self._database_url) as connection:
            connection.execute(SCHEMA_SQL)

    def create(
        self, *, token_hash: str, user_id: str, expires_at: datetime | None
    ) -> CaregiverAccessToken:
        now = datetime.now(tz=UTC)
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            row = connection.execute(
                """
                INSERT INTO caregiver_access_tokens (
                    token_hash, user_id, created_at, expires_at, revoked_at
                )
                VALUES (%s, %s, %s, %s, NULL)
                RETURNING token_hash, user_id, created_at, expires_at, revoked_at
                """,
                (token_hash, user_id, now, expires_at),
            ).fetchone()

        assert row is not None  # RETURNING always yields a row on insert
        return _to_token(row)

    def get_active(self, token_hash: str, now: datetime) -> CaregiverAccessToken | None:
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            row = connection.execute(
                """
                SELECT token_hash, user_id, created_at, expires_at, revoked_at
                FROM caregiver_access_tokens
                WHERE token_hash = %s
                """,
                (token_hash,),
            ).fetchone()

        if row is None:
            return None
        token = _to_token(row)
        return token if token.is_active(now) else None

    def revoke_for_user(self, user_id: str) -> int:
        now = datetime.now(tz=UTC)
        with psycopg.connect(self._database_url) as connection:
            cursor = connection.execute(
                """
                UPDATE caregiver_access_tokens
                SET revoked_at = %s
                WHERE user_id = %s AND revoked_at IS NULL
                """,
                (now, user_id),
            )
            return cursor.rowcount


def _to_token(row: dict[str, object]) -> CaregiverAccessToken:
    return CaregiverAccessToken(
        token_hash=str(row["token_hash"]),
        user_id=str(row["user_id"]),
        created_at=_as_datetime(row["created_at"]),
        expires_at=_as_optional_datetime(row["expires_at"]),
        revoked_at=_as_optional_datetime(row["revoked_at"]),
    )


def _as_datetime(value: object) -> datetime:
    assert isinstance(value, datetime)
    return value


def _as_optional_datetime(value: object) -> datetime | None:
    if value is None:
        return None
    assert isinstance(value, datetime)
    return value
