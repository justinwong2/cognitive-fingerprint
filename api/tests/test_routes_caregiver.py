from __future__ import annotations

from collections.abc import Generator
from datetime import date
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.config import get_settings as config_get_settings
from app.main import create_app
from app.notifications.caregiver_access import InMemoryCaregiverAccessStore
from app.notifications.caregivers import InMemoryCaregiverDirectory
from app.routes import caregiver as caregiver_module
from app.routes import demo as demo_module
from app.synthetic.config import load_config as load_synthetic_config
from app.synthetic.seed_demo import DEFAULT_SEED_DEVICE_ID, build_seed_demo_history

USER_ID = "usr_demo_001"
SECRET = "test-ingestion-secret"


@pytest.fixture
def store() -> InMemoryCaregiverAccessStore:
    return InMemoryCaregiverAccessStore()


@pytest.fixture
def directory() -> InMemoryCaregiverDirectory:
    return InMemoryCaregiverDirectory()


@pytest.fixture
def client(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    store: InMemoryCaregiverAccessStore,
    directory: InMemoryCaregiverDirectory,
) -> Generator[TestClient]:
    settings = Settings(
        app_env="local",
        database_url=f"sqlite+pysqlite:///{tmp_path / 'caregiver.db'}",
        ingestion_auth_secret=SECRET,
        demo_mode=True,
        feature_demo_drift=True,
        caregiver_base_url="https://example.test",
        log_level="warning",
    )
    app = create_app(settings=settings)
    # Demo routes read app.config.get_settings (env-backed), not app.state; override it so
    # the demo flags, caregiver_base_url, etc. come from the test settings, not api/.env.
    app.dependency_overrides[config_get_settings] = lambda: settings
    app.dependency_overrides[demo_module._caregiver_directory] = lambda: directory

    # The Postgres store factories key off database_url; in a sqlite test point them at
    # the shared in-memory doubles so invite and dashboard see the same tokens/mapping.
    monkeypatch.setattr(demo_module, "get_caregiver_access_store", lambda _s: store)
    monkeypatch.setattr(caregiver_module, "get_caregiver_access_store", lambda _s: store)
    monkeypatch.setattr(caregiver_module, "get_caregiver_directory", lambda _s: directory)
    # Keep the invite hermetic — no real SMTP from the background task.
    monkeypatch.setattr(demo_module, "send_caregiver_invite", lambda **_kwargs: None)

    with TestClient(app) as test_client:
        yield test_client


def _invite(client: TestClient) -> str:
    response = client.post(
        "/v1/demo/invite-caregiver",
        json={"caregiver_email": "caregiver@example.com", "display_name": "Mum"},
    )
    assert response.status_code == 200
    url = response.json()["magic_link_url"]
    assert url.startswith("https://example.test/caregiver/")
    return url.rsplit("/", 1)[-1]


def _seed(client: TestClient, *, scenario: str = "drift", history_days: int = 120) -> list[dict]:
    vectors = build_seed_demo_history(
        load_synthetic_config(),
        scenario=scenario,
        user_id=USER_ID,
        device_id=DEFAULT_SEED_DEVICE_ID,
        end_date=date(2026, 7, 6),
        history_days=history_days,
    )
    payloads = [vector.model_dump(mode="json") for vector in vectors]
    for payload in payloads:
        assert (
            client.post(
                "/v1/ingest/daily-features",
                json=payload,
                headers={"Authorization": f"Bearer {SECRET}"},
            ).status_code
            == 202
        )
    return payloads


def _seed_drift(client: TestClient) -> list[dict]:
    return _seed(client)


@pytest.mark.api
@pytest.mark.detection
def test_caregiver_dashboard_renders_after_invite_and_drift(client: TestClient) -> None:
    _seed_drift(client)
    token = _invite(client)

    response = client.get(f"/caregiver/{token}")

    assert response.status_code == 200
    body = response.text
    assert "Mum" in body
    assert "not a diagnosis" in body.lower()
    # Sustained drift -> conversation-oriented copy and at least one plain-language signal label.
    assert "worth a conversation" in body.lower()
    assert "Typing rhythm" in body or "Mouse steadiness" in body
    assert "Shared steadiness check-in" in body
    assert "Read-only view" in body
    assert "Your privacy is protected" in body
    assert "You're in control" in body


@pytest.mark.api
@pytest.mark.privacy
def test_caregiver_dashboard_exposes_no_raw_stats_or_banned_words(client: TestClient) -> None:
    _seed_drift(client)
    token = _invite(client)

    body = client.get(f"/caregiver/{token}").text.lower()

    for raw in ("flight_time", "movement_speed", "composite_z", "mahalanobis", "cusum"):
        assert raw not in body
    for banned in ("dementia", "cognitive decline", "impairment"):
        assert banned not in body


@pytest.mark.api
@pytest.mark.detection
def test_caregiver_dashboard_shows_learning_state_for_short_history(client: TestClient) -> None:
    """A calibrating history (< 42 usable days) must not surface a tier or drift
    language to the caregiver — same rule as the user dashboard."""
    _seed(client, scenario="stable", history_days=10)
    token = _invite(client)

    response = client.get(f"/caregiver/{token}")

    assert response.status_code == 200
    body = response.text
    assert "No patterns to show yet" in body
    assert "sustained change" not in body.lower()
    assert "Things look steady" not in body


@pytest.mark.api
@pytest.mark.detection
def test_caregiver_dashboard_tolerates_captured_day_missing_configured_metrics(
    client: TestClient,
) -> None:
    """A real captured day missing a configured metric (e.g. semantic coherence)
    must replay as a thin day, never crash the caregiver view."""
    payloads = _seed_drift(client)
    incomplete = payloads[-1]
    incomplete["date"] = "2026-07-07"
    incomplete["quality"]["source"] = "captured_local"
    del incomplete["feature_groups"]["linguistic"]["semantic_coherence_global"]
    assert (
        client.post(
            "/v1/ingest/daily-features",
            json=incomplete,
            headers={"Authorization": f"Bearer {SECRET}"},
        ).status_code
        == 202
    )
    token = _invite(client)

    response = client.get(f"/caregiver/{token}")

    assert response.status_code == 200
    assert "sustained change" in response.text.lower()


@pytest.mark.api
def test_caregiver_dashboard_shows_no_data_state_without_history(client: TestClient) -> None:
    token = _invite(client)

    response = client.get(f"/caregiver/{token}")

    assert response.status_code == 200
    assert "No patterns to show yet" in response.text
    assert "Not enough data" in response.text


@pytest.mark.security
def test_revoked_link_stops_working(client: TestClient) -> None:
    token = _invite(client)
    assert client.get(f"/caregiver/{token}").status_code == 200

    revoke = client.post("/v1/demo/revoke-caregiver-access", json={"user_id": USER_ID})
    assert revoke.status_code == 200
    assert revoke.json()["revoked"] == 1

    dead = client.get(f"/caregiver/{token}")
    assert dead.status_code == 404
    assert "isn't active" in dead.text


@pytest.mark.security
def test_unknown_token_returns_inactive_page(client: TestClient) -> None:
    response = client.get("/caregiver/definitely-not-a-real-token")

    assert response.status_code == 404
    assert "isn't active" in response.text


@pytest.mark.api
def test_demo_invite_and_revoke_404_when_demo_disabled(tmp_path: Path) -> None:
    settings = Settings(
        app_env="local",
        database_url=f"sqlite+pysqlite:///{tmp_path / 'demo-disabled.db'}",
        demo_mode=False,
    )
    app = create_app(settings=settings)
    app.dependency_overrides[config_get_settings] = lambda: settings
    with TestClient(app) as client:
        assert (
            client.post(
                "/v1/demo/invite-caregiver",
                json={"caregiver_email": "caregiver@example.com"},
            ).status_code
            == 404
        )
        assert (
            client.post("/v1/demo/revoke-caregiver-access", json={"user_id": USER_ID}).status_code
            == 404
        )
