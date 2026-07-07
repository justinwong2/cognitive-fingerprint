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


def _seed_drift(client: TestClient) -> None:
    vectors = build_seed_demo_history(
        load_synthetic_config(),
        scenario="drift",
        user_id=USER_ID,
        device_id=DEFAULT_SEED_DEVICE_ID,
        end_date=date(2026, 7, 6),
        history_days=120,
    )
    for vector in vectors:
        assert (
            client.post(
                "/v1/ingest/daily-features",
                json=vector.model_dump(mode="json"),
                headers={"Authorization": f"Bearer {SECRET}"},
            ).status_code
            == 202
        )


@pytest.mark.api
def test_caregiver_dashboard_renders_after_invite_and_history(client: TestClient) -> None:
    _seed_drift(client)
    token = _invite(client)

    response = client.get(f"/caregiver/{token}")

    assert response.status_code == 200
    body = response.text
    assert "Mum" in body
    assert "Caregiver check-in" in body
    assert "Read-only access active" in body
    assert "Daily steadiness trend" in body
    assert "Overall steadiness line chart" in body
    assert "not a diagnosis" in body.lower()
    assert "Typing rhythm" in body or "Mouse steadiness" in body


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
def test_caregiver_dashboard_shows_no_data_state_without_history(client: TestClient) -> None:
    token = _invite(client)

    response = client.get(f"/caregiver/{token}")

    assert response.status_code == 200
    assert "Caregiver check-in" in response.text
    assert "No patterns to show yet" in response.text


@pytest.mark.security
def test_unknown_token_returns_inactive_page(client: TestClient) -> None:
    response = client.get("/caregiver/definitely-not-a-real-token")

    assert response.status_code == 404
    assert "isn't active" in response.text


@pytest.mark.security
def test_token_lookup_error_returns_inactive_page(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fail_store(*_args: object, **_kwargs: object) -> object:
        raise RuntimeError("token store unavailable")

    monkeypatch.setattr(caregiver_module, "get_caregiver_access_store", fail_store)

    response = client.get("/caregiver/any-token")

    assert response.status_code == 404
    assert "isn't active" in response.text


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


@pytest.mark.api
def test_demo_invite_and_revoke_404_when_demo_disabled() -> None:
    app = create_app(settings=Settings(app_env="local", demo_mode=False))
    app.dependency_overrides[config_get_settings] = lambda: Settings(demo_mode=False)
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
