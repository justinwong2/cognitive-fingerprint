from __future__ import annotations

import secrets
from datetime import UTC, datetime

import psycopg
from psycopg import errors
from psycopg.rows import dict_row

from app.auth import AuthSession, AuthUser, DuplicateUserError, normalize_email
from app.db.dsn import to_psycopg_dsn

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS app_users (
    user_id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_app_users_email ON app_users (email);

CREATE TABLE IF NOT EXISTS auth_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES app_users(user_id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ix_auth_sessions_user_id ON auth_sessions (user_id);
"""


class PostgresAuthStore:
    def __init__(self, database_url: str) -> None:
        self._database_url = to_psycopg_dsn(database_url)
        self.ensure_schema()

    def ensure_schema(self) -> None:
        with psycopg.connect(self._database_url) as connection:
            connection.execute(SCHEMA_SQL)

    def create_user(self, *, email: str, display_name: str, password_hash: str) -> AuthUser:
        now = datetime.now(tz=UTC)
        user_id = f"usr_{secrets.token_urlsafe(18)}"
        normalized_email = normalize_email(email)
        try:
            with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
                row = connection.execute(
                    """
                    INSERT INTO app_users (user_id, email, display_name, password_hash, created_at)
                    VALUES (%s, %s, %s, %s, %s)
                    RETURNING user_id, email, display_name, password_hash, created_at
                    """,
                    (user_id, normalized_email, display_name, password_hash, now),
                ).fetchone()
        except errors.UniqueViolation as exc:
            raise DuplicateUserError("user already exists") from exc

        assert row is not None
        return _to_user(row)

    def get_user_by_email(self, email: str) -> AuthUser | None:
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            row = connection.execute(
                """
                SELECT user_id, email, display_name, password_hash, created_at
                FROM app_users
                WHERE email = %s
                """,
                (normalize_email(email),),
            ).fetchone()
        return _to_user(row) if row is not None else None

    def get_user_by_id(self, user_id: str) -> AuthUser | None:
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            row = connection.execute(
                """
                SELECT user_id, email, display_name, password_hash, created_at
                FROM app_users
                WHERE user_id = %s
                """,
                (user_id,),
            ).fetchone()
        return _to_user(row) if row is not None else None

    def create_session(self, *, token_hash: str, user_id: str, expires_at: datetime) -> AuthSession:
        now = datetime.now(tz=UTC)
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            row = connection.execute(
                """
                INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at, revoked_at)
                VALUES (%s, %s, %s, %s, NULL)
                RETURNING token_hash, user_id, created_at, expires_at, revoked_at
                """,
                (token_hash, user_id, now, expires_at),
            ).fetchone()
        assert row is not None
        return _to_session(row)

    def get_active_session(self, token_hash: str, now: datetime) -> AuthSession | None:
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            row = connection.execute(
                """
                SELECT token_hash, user_id, created_at, expires_at, revoked_at
                FROM auth_sessions
                WHERE token_hash = %s
                """,
                (token_hash,),
            ).fetchone()

        if row is None:
            return None
        session = _to_session(row)
        return session if session.is_active(now) else None

    def revoke_session(self, token_hash: str) -> bool:
        now = datetime.now(tz=UTC)
        with psycopg.connect(self._database_url) as connection:
            cursor = connection.execute(
                """
                UPDATE auth_sessions
                SET revoked_at = %s
                WHERE token_hash = %s AND revoked_at IS NULL
                """,
                (now, token_hash),
            )
            return cursor.rowcount > 0


def _to_user(row: dict[str, object]) -> AuthUser:
    return AuthUser(
        user_id=str(row["user_id"]),
        email=str(row["email"]),
        display_name=str(row["display_name"]),
        password_hash=str(row["password_hash"]),
        created_at=_as_datetime(row["created_at"]),
    )


def _to_session(row: dict[str, object]) -> AuthSession:
    return AuthSession(
        token_hash=str(row["token_hash"]),
        user_id=str(row["user_id"]),
        created_at=_as_datetime(row["created_at"]),
        expires_at=_as_datetime(row["expires_at"]),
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
