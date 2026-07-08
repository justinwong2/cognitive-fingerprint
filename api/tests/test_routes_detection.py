from __future__ import annotations

from datetime import date

import pytest
from fastapi.testclient import TestClient

from app.notifications.caregivers import CaregiverMapping, InMemoryCaregiverDirectory
from app.notifications.publisher import (
    AlertPublishResult,
    InMemoryAlertDedupRepository,
    Tier2AlertEvent,
)
from app.synthetic.config import load_config as load_synthetic_config
from app.synthetic.seed_demo import DEFAULT_SEED_DEVICE_ID, build_seed_demo_history

USER_ID = "usr_demo_001"


def _seed_history(client: TestClient, headers: dict[str, str], scenario: str) -> int:
    """Ingest a synthetic history and return how many daily vectors were posted.

    The generator emits a vector only for usable days within the window (it skips
    absence gaps), so the count is data-dependent, not the window length.
    """
    vectors = build_seed_demo_history(
        load_synthetic_config(),
        scenario=scenario,
        user_id=USER_ID,
        device_id=DEFAULT_SEED_DEVICE_ID,
        end_date=date(2026, 7, 6),
        history_days=120,
    )
    for vector in vectors:
        response = client.post(
            "/v1/ingest/daily-features",
            json=vector.model_dump(mode="json"),
            headers=headers,
        )
        assert response.status_code == 202
    return len(vectors)


def _mapping(consent: bool) -> CaregiverMapping:
    return CaregiverMapping(
        user_id=USER_ID,
        caregiver_email="caregiver@example.com",
        display_name="Mum",
        consent=consent,
        dashboard_url="https://example.test/dashboard",
    )


@pytest.mark.api
def test_trajectory_404_without_history(api_client: TestClient) -> None:
    response = api_client.get(f"/v1/users/{USER_ID}/detection/trajectory")

    assert response.status_code == 404


@pytest.mark.api
@pytest.mark.detection
def test_trajectory_persisted_on_ingest_and_reaches_tier2(
    api_client: TestClient, auth_headers: dict[str, str]
) -> None:
    ingested = _seed_history(api_client, auth_headers, scenario="drift")

    response = api_client.get(f"/v1/users/{USER_ID}/detection/trajectory")

    assert response.status_code == 200
    body = response.json()
    assert body["detector"] == "drift-detector-v2"
    points = body["points"]
    # One persisted result per ingested daily vector, in date order.
    assert len(points) == ingested
    assert points[0]["date"] < points[-1]["date"]
    tiers = [point["tier"] for point in points]
    # Calibrating/steady early, sustained multi-signal drift by the end.
    assert tiers[0] == "tier_0"
    assert tiers[-1] == "tier_2"
    assert "tier_2" in tiers


@pytest.mark.api
@pytest.mark.detection
def test_trajectory_stays_tier0_after_holiday_dip(
    api_client: TestClient, auth_headers: dict[str, str]
) -> None:
    _seed_history(api_client, auth_headers, scenario="holiday-dip")

    response = api_client.get(f"/v1/users/{USER_ID}/detection/trajectory")

    assert response.status_code == 200
    points = response.json()["points"]
    tiers = [point["tier"] for point in points]
    # A temporary dip may raise a transient tier_1, but must never sustain into a
    # tier_2 family alert, and the person recovers to steady by the end.
    assert "tier_2" not in tiers
    assert points[-1]["tier"] == "tier_0"


@pytest.mark.api
def test_send_tier2_alert_404_without_history(api_client: TestClient) -> None:
    response = api_client.post(f"/v1/users/{USER_ID}/tier2-alert/send")

    assert response.status_code == 404


@pytest.mark.api
@pytest.mark.detection
def test_send_tier2_alert_unavailable_without_sustained_change(
    api_client: TestClient, auth_headers: dict[str, str]
) -> None:
    _seed_history(api_client, auth_headers, scenario="holiday-dip")

    response = api_client.post(f"/v1/users/{USER_ID}/tier2-alert/send")

    assert response.status_code == 200
    assert response.json()["status"] == "unavailable"


@pytest.mark.api
@pytest.mark.detection
def test_send_tier2_alert_publishes_for_consenting_caregiver(
    api_client: TestClient,
    auth_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.routes import detection

    _seed_history(api_client, auth_headers, scenario="drift")

    directory = InMemoryCaregiverDirectory()
    directory.upsert(_mapping(consent=True))
    monkeypatch.setattr(detection, "get_caregiver_directory", lambda _settings: directory)

    captured: dict[str, Tier2AlertEvent] = {}

    def fake_publish(*, event: Tier2AlertEvent, settings: object) -> AlertPublishResult:
        captured["event"] = event
        return AlertPublishResult(status="sent", sent=True, provider="mailpit")

    monkeypatch.setattr(detection, "publish_tier2_alert", fake_publish)

    response = api_client.post(f"/v1/users/{USER_ID}/tier2-alert/send")

    assert response.status_code == 200
    assert response.json()["status"] == "sent"
    event = captured["event"]
    assert event.tier == "tier_2"
    assert event.caregiver_email == "caregiver@example.com"
    # Plain-language signal chips only; a Tier 2 event always names at least one.
    assert event.signal_labels
    assert event.dedup_key.startswith(f"{USER_ID}:tier_2:")


@pytest.mark.api
@pytest.mark.detection
def test_send_tier2_alert_unavailable_without_consent(
    api_client: TestClient,
    auth_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.routes import detection

    _seed_history(api_client, auth_headers, scenario="drift")

    directory = InMemoryCaregiverDirectory()
    directory.upsert(_mapping(consent=False))
    monkeypatch.setattr(detection, "get_caregiver_directory", lambda _settings: directory)

    response = api_client.post(f"/v1/users/{USER_ID}/tier2-alert/send")

    assert response.status_code == 200
    assert response.json()["status"] == "unavailable"


@pytest.mark.api
@pytest.mark.detection
def test_self_status_reports_alert_available_for_consenting_caregiver(
    api_client: TestClient,
    auth_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.routes import self_status

    _seed_history(api_client, auth_headers, scenario="drift")

    directory = InMemoryCaregiverDirectory()
    directory.upsert(_mapping(consent=True))
    dedup = InMemoryAlertDedupRepository()
    monkeypatch.setattr(self_status, "get_caregiver_directory", lambda _settings: directory)
    monkeypatch.setattr(self_status, "get_alert_dedup_repository", lambda _settings: dedup)

    response = api_client.get(f"/v1/users/{USER_ID}/self-status")

    assert response.status_code == 200
    body = response.json()
    assert body["tier"] == "tier_2"
    # Tier 2 + consent + nothing sent yet → the dashboard may offer the action,
    # but nothing has been shared automatically.
    assert body["alert_available"] is True
    assert body["caregiver_disclosure"]["shared"] is False
