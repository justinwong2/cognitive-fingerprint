from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from threading import Lock
from typing import Protocol

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import Settings, get_settings

PASSWORD_ALGORITHM = "pbkdf2_sha256"
PASSWORD_ITERATIONS = 210_000
SESSION_TOKEN_BYTES = 32

bearer_scheme = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class AuthUser:
    user_id: str
    email: str
    display_name: str
    password_hash: str
    created_at: datetime


@dataclass(frozen=True)
class AuthSession:
    token_hash: str
    user_id: str
    created_at: datetime
    expires_at: datetime
    revoked_at: datetime | None = None

    def is_active(self, now: datetime) -> bool:
        return self.revoked_at is None and now < self.expires_at


class AuthStore(Protocol):
    def create_user(self, *, email: str, display_name: str, password_hash: str) -> AuthUser: ...

    def get_user_by_email(self, email: str) -> AuthUser | None: ...

    def get_user_by_id(self, user_id: str) -> AuthUser | None: ...

    def create_session(
        self, *, token_hash: str, user_id: str, expires_at: datetime
    ) -> AuthSession: ...

    def get_active_session(self, token_hash: str, now: datetime) -> AuthSession | None: ...

    def revoke_session(self, token_hash: str) -> bool: ...


class DuplicateUserError(ValueError):
    pass


class InMemoryAuthStore:
    def __init__(self) -> None:
        self._users_by_id: dict[str, AuthUser] = {}
        self._email_to_user_id: dict[str, str] = {}
        self._sessions: dict[str, AuthSession] = {}
        self._lock = Lock()

    def create_user(self, *, email: str, display_name: str, password_hash: str) -> AuthUser:
        normalized_email = normalize_email(email)
        now = datetime.now(tz=UTC)
        user = AuthUser(
            user_id=f"usr_{secrets.token_urlsafe(18)}",
            email=normalized_email,
            display_name=display_name,
            password_hash=password_hash,
            created_at=now,
        )
        with self._lock:
            if normalized_email in self._email_to_user_id:
                raise DuplicateUserError("user already exists")
            self._users_by_id[user.user_id] = user
            self._email_to_user_id[normalized_email] = user.user_id
        return user

    def get_user_by_email(self, email: str) -> AuthUser | None:
        normalized_email = normalize_email(email)
        with self._lock:
            user_id = self._email_to_user_id.get(normalized_email)
            return self._users_by_id.get(user_id) if user_id is not None else None

    def get_user_by_id(self, user_id: str) -> AuthUser | None:
        with self._lock:
            return self._users_by_id.get(user_id)

    def create_session(self, *, token_hash: str, user_id: str, expires_at: datetime) -> AuthSession:
        session = AuthSession(
            token_hash=token_hash,
            user_id=user_id,
            created_at=datetime.now(tz=UTC),
            expires_at=expires_at,
        )
        with self._lock:
            self._sessions[token_hash] = session
        return session

    def get_active_session(self, token_hash: str, now: datetime) -> AuthSession | None:
        with self._lock:
            session = self._sessions.get(token_hash)
        if session is None or not session.is_active(now):
            return None
        return session

    def revoke_session(self, token_hash: str) -> bool:
        now = datetime.now(tz=UTC)
        with self._lock:
            session = self._sessions.get(token_hash)
            if session is None or session.revoked_at is not None:
                return False
            self._sessions[token_hash] = replace(session, revoked_at=now)
            return True


def normalize_email(email: str) -> str:
    return email.strip().lower()


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        PASSWORD_ITERATIONS,
    )
    return "$".join(
        [
            PASSWORD_ALGORITHM,
            str(PASSWORD_ITERATIONS),
            base64.urlsafe_b64encode(salt).decode("ascii"),
            base64.urlsafe_b64encode(digest).decode("ascii"),
        ]
    )


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algorithm, iterations_raw, salt_raw, digest_raw = stored_hash.split("$", 3)
        if algorithm != PASSWORD_ALGORITHM:
            return False
        iterations = int(iterations_raw)
        salt = base64.urlsafe_b64decode(salt_raw.encode("ascii"))
        expected = base64.urlsafe_b64decode(digest_raw.encode("ascii"))
    except (ValueError, TypeError):
        return False

    actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return hmac.compare_digest(actual, expected)


def mint_session_token() -> str:
    return secrets.token_urlsafe(SESSION_TOKEN_BYTES)


def hash_session_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def session_expiry(*, created_at: datetime, ttl_hours: int) -> datetime:
    return created_at + timedelta(hours=ttl_hours)


_default_auth_store = InMemoryAuthStore()


@lru_cache(maxsize=8)
def _get_postgres_auth_store(database_url: str) -> AuthStore:
    from app.db.auth import PostgresAuthStore

    return PostgresAuthStore(database_url)


def get_auth_store(settings: Settings | None = None) -> AuthStore:
    if settings is not None and settings.database_url.startswith(("postgresql://", "postgresql+")):
        return _get_postgres_auth_store(settings.database_url)
    return _default_auth_store


def current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    settings: Settings = Depends(get_settings),
) -> AuthUser:
    if credentials is None:
        raise HTTPException(status_code=401, detail="Missing bearer token")

    token_hash = hash_session_token(credentials.credentials)
    store = get_auth_store(settings)
    session = store.get_active_session(token_hash, datetime.now(tz=UTC))
    if session is None:
        raise HTTPException(status_code=401, detail="Invalid bearer token")

    user = store.get_user_by_id(session.user_id)
    if user is None:
        raise HTTPException(status_code=401, detail="Invalid bearer token")
    return user
