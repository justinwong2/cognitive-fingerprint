from __future__ import annotations

import hashlib
import secrets
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from threading import Lock
from typing import Protocol

from app.config import Settings


def mint_token() -> str:
    """Return a fresh, unguessable magic-link token (raw; lives only in the URL/email)."""
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    """Return the at-rest identifier for a token. Only the hash is ever stored."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def token_expiry(*, created_at: datetime, ttl_days: int) -> datetime | None:
    """Compute an expiry, or ``None`` when TTL is non-positive (never expires)."""
    if ttl_days <= 0:
        return None
    return created_at + timedelta(days=ttl_days)


@dataclass(frozen=True)
class CaregiverAccessToken:
    """One caregiver's read-only access grant, identified by the token hash.

    The raw token is never stored; ``token_hash`` is the SHA-256 of the value carried in
    the magic link. ``revoked_at`` supports soft-revoke so access history stays auditable.
    """

    token_hash: str
    user_id: str
    created_at: datetime
    expires_at: datetime | None
    revoked_at: datetime | None = None

    def is_active(self, now: datetime) -> bool:
        if self.revoked_at is not None:
            return False
        if self.expires_at is not None and now >= self.expires_at:
            return False
        return True


class CaregiverAccessStore(Protocol):
    def create(
        self, *, token_hash: str, user_id: str, expires_at: datetime | None
    ) -> CaregiverAccessToken: ...

    def get_active(self, token_hash: str, now: datetime) -> CaregiverAccessToken | None: ...

    def revoke_for_user(self, user_id: str) -> int: ...


class InMemoryCaregiverAccessStore:
    """Process-local access-token store for local runs and tests."""

    def __init__(self) -> None:
        self._rows: dict[str, CaregiverAccessToken] = {}
        self._lock = Lock()

    def create(
        self, *, token_hash: str, user_id: str, expires_at: datetime | None
    ) -> CaregiverAccessToken:
        now = datetime.now(tz=UTC)
        token = CaregiverAccessToken(
            token_hash=token_hash,
            user_id=user_id,
            created_at=now,
            expires_at=expires_at,
            revoked_at=None,
        )
        with self._lock:
            self._rows[token_hash] = token
        return token

    def get_active(self, token_hash: str, now: datetime) -> CaregiverAccessToken | None:
        with self._lock:
            token = self._rows.get(token_hash)
        if token is None or not token.is_active(now):
            return None
        return token

    def revoke_for_user(self, user_id: str) -> int:
        now = datetime.now(tz=UTC)
        revoked = 0
        with self._lock:
            for key, token in list(self._rows.items()):
                if token.user_id == user_id and token.revoked_at is None:
                    self._rows[key] = replace(token, revoked_at=now)
                    revoked += 1
        return revoked


def verify_token(
    store: CaregiverAccessStore,
    *,
    raw_token: str,
    now: datetime | None = None,
) -> CaregiverAccessToken | None:
    """Resolve a raw magic-link token to its active grant, or ``None``.

    Hashes the presented token and looks it up; the store returns nothing for unknown,
    expired, or revoked tokens. Lookup is by hash, so no raw token is compared or stored.
    """
    resolved_now = now or datetime.now(tz=UTC)
    return store.get_active(hash_token(raw_token), resolved_now)


_default_access_store = InMemoryCaregiverAccessStore()


@lru_cache(maxsize=8)
def _get_postgres_access_store(database_url: str) -> CaregiverAccessStore:
    from app.db.caregiver_access import PostgresCaregiverAccessStore

    return PostgresCaregiverAccessStore(database_url)


def get_caregiver_access_store(settings: Settings | None = None) -> CaregiverAccessStore:
    if settings is not None and settings.database_url:
        return _get_postgres_access_store(settings.database_url)
    return _default_access_store
