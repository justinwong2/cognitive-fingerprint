from __future__ import annotations

from collections.abc import Generator
from datetime import UTC, date, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.auth import AuthUser
from app.config import Settings
from app.config import get_settings as config_get_settings
from app.main import create_app
from app.notifications.caregiver_access import InMemoryCaregiverAccessStore
from app.notifications.caregivers import CaregiverMapping, InMemoryCaregiverDirectory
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


def _invite(
    client: TestClient,
    *,
    owner_name: str = "Margaret",
    caregiver_email: str = "sarah.tan@gmail.com",
) -> str:
    response = client.post(
        "/v1/demo/invite-caregiver",
        json={"caregiver_email": caregiver_email, "display_name": owner_name},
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
def test_share_context_prefers_current_user_display_name(
    monkeypatch: pytest.MonkeyPatch,
    directory: InMemoryCaregiverDirectory,
) -> None:
    settings = Settings(app_env="local", database_url="sqlite+pysqlite:///:memory:")
    directory.upsert(
        CaregiverMapping(
            user_id=USER_ID,
            caregiver_email="sarah.tan@gmail.com",
            display_name="Family member",
            consent=True,
            dashboard_url="https://example.test/caregiver/token",
        )
    )

    class AuthStoreStub:
        def get_user_by_id(self, user_id: str) -> AuthUser | None:
            assert user_id == USER_ID
            return AuthUser(
                user_id=USER_ID,
                email="margaret@example.test",
                display_name="Margaret",
                password_hash="unused",
                created_at=datetime.now(tz=UTC),
            )

    monkeypatch.setattr(caregiver_module, "get_caregiver_directory", lambda _settings: directory)
    monkeypatch.setattr(caregiver_module, "get_auth_store", lambda _settings: AuthStoreStub())

    share = caregiver_module._share_context(USER_ID, settings)

    assert share.owner_name == "Margaret"
    assert share.viewer_name == "Sarah"


@pytest.mark.api
def test_share_context_prefers_saved_caregiver_name(
    monkeypatch: pytest.MonkeyPatch,
    directory: InMemoryCaregiverDirectory,
) -> None:
    settings = Settings(app_env="local", database_url="sqlite+pysqlite:///:memory:")
    directory.upsert(
        CaregiverMapping(
            user_id=USER_ID,
            caregiver_email="sarah.tan@gmail.com",
            display_name="Margaret",
            consent=True,
            dashboard_url="https://example.test/caregiver/token",
            caregiver_name="Sarah Tan",
        )
    )

    monkeypatch.setattr(caregiver_module, "get_caregiver_directory", lambda _settings: directory)
    monkeypatch.setattr(caregiver_module, "get_auth_store", lambda _settings: None)

    share = caregiver_module._share_context(USER_ID, settings)

    # The caregiver's saved name wins over the email-derived fallback for the viewer,
    # and the monitored person's name stays the owner label.
    assert share.viewer_name == "Sarah Tan"
    assert share.owner_name == "Margaret"


@pytest.mark.api
@pytest.mark.detection
def test_caregiver_dashboard_renders_after_invite_and_drift(client: TestClient) -> None:
    _seed_drift(client)
    token = _invite(client)
    dashboard = client.get(f"/v1/users/{USER_ID}/dashboard").json()

    response = client.get(f"/caregiver/{token}")

    assert response.status_code == 200
    body = response.text
    assert "Margaret" in body
    assert "Viewing Margaret's dashboard" in body
    assert "Shared with you securely" in body
    assert "she can see this same view" in body
    assert "Viewing as" in body
    assert "Sarah (family)" in body
    assert "not a diagnosis" in body.lower()
    # The caregiver page renders the same current dashboard model as the user view.
    assert dashboard["status"]["headline"] in body
    assert dashboard["overall_steadiness"][-1]["date"] in body
    for group in dashboard["groups"]:
        assert group["label"] in body
    assert "Writing clarity" in body
    assert "Routine shape" in body
    assert "Overall steadiness" in body
    assert "Month" in body
    assert ">Day<" not in body
    assert ">Week<" not in body
    assert "last 31 days" in body
    assert "steadiness-line-recent" in body
    assert "steadiness-projection-line" in body
    assert "normal range" in body
    assert "Privacy is protected" in body
    assert "Shared with you" in body
    assert "From Margaret" in body


@pytest.mark.api
@pytest.mark.detection
def test_caregiver_dashboard_uses_latest_saved_day(client: TestClient) -> None:
    payloads = _seed_drift(client)
    latest = payloads[-1]
    latest["date"] = "2026-07-08"
    latest["quality"]["source"] = "captured_local"
    assert (
        client.post(
            "/v1/ingest/daily-features",
            json=latest,
            headers={"Authorization": f"Bearer {SECRET}"},
        ).status_code
        == 202
    )
    token = _invite(client)

    response = client.get(f"/caregiver/{token}")

    assert response.status_code == 200
    assert "2026-07-08" in response.text
    assert "up to date" in response.text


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
    dashboard = client.get(f"/v1/users/{USER_ID}/dashboard").json()

    response = client.get(f"/caregiver/{token}")

    assert response.status_code == 200
    body = response.text
    assert "Learning Margaret" in body
    assert "rhythm" in body
    assert f"day {dashboard['usable_day_count']} of {dashboard['baseline_usable_days']}" in body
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
    assert "Waiting for saved data" in response.text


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
