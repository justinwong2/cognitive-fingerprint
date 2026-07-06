from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from app.notifications.caregiver_access import (
    InMemoryCaregiverAccessStore,
    hash_token,
    mint_token,
    token_expiry,
    verify_token,
)

NOW = datetime(2026, 7, 7, 12, 0, tzinfo=UTC)


@pytest.mark.notifications
def test_mint_token_is_unguessable_and_unique() -> None:
    tokens = {mint_token() for _ in range(100)}
    assert len(tokens) == 100
    assert all(len(token) >= 32 for token in tokens)


@pytest.mark.notifications
def test_hash_token_is_stable_and_not_the_raw_token() -> None:
    token = mint_token()
    assert hash_token(token) == hash_token(token)
    assert hash_token(token) != token


@pytest.mark.notifications
def test_token_expiry_respects_ttl() -> None:
    assert token_expiry(created_at=NOW, ttl_days=0) is None
    assert token_expiry(created_at=NOW, ttl_days=-1) is None
    assert token_expiry(created_at=NOW, ttl_days=30) == NOW + timedelta(days=30)


@pytest.mark.notifications
def test_verify_returns_active_token() -> None:
    store = InMemoryCaregiverAccessStore()
    raw = mint_token()
    store.create(token_hash=hash_token(raw), user_id="usr_demo_001", expires_at=None)

    grant = verify_token(store, raw_token=raw, now=NOW)

    assert grant is not None
    assert grant.user_id == "usr_demo_001"


@pytest.mark.security
def test_verify_rejects_unknown_token() -> None:
    store = InMemoryCaregiverAccessStore()
    assert verify_token(store, raw_token=mint_token(), now=NOW) is None


@pytest.mark.security
def test_verify_rejects_expired_token() -> None:
    store = InMemoryCaregiverAccessStore()
    raw = mint_token()
    store.create(
        token_hash=hash_token(raw),
        user_id="usr_demo_001",
        expires_at=NOW - timedelta(seconds=1),
    )

    assert verify_token(store, raw_token=raw, now=NOW) is None


@pytest.mark.security
def test_revoke_disables_all_of_a_users_tokens() -> None:
    store = InMemoryCaregiverAccessStore()
    first, second = mint_token(), mint_token()
    store.create(token_hash=hash_token(first), user_id="usr_demo_001", expires_at=None)
    store.create(token_hash=hash_token(second), user_id="usr_demo_001", expires_at=None)
    store.create(token_hash=hash_token(mint_token()), user_id="other", expires_at=None)

    revoked = store.revoke_for_user("usr_demo_001")

    assert revoked == 2
    assert verify_token(store, raw_token=first, now=NOW) is None
    assert verify_token(store, raw_token=second, now=NOW) is None
