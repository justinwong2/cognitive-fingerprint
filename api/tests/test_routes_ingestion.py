from datetime import date, timedelta
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from app.detection.repository import InMemoryDetectionRepository
from app.main import create_app
from app.notifications.caregivers import CaregiverMapping, InMemoryCaregiverDirectory
from app.routes.ingestion import _caregiver_directory, _repository


def _payload(day: date, *, shifted: bool = False) -> dict[str, object]:
    offset = 40.0 if shifted else 0.0
    return {
        "user_id": "usr_demo_001",
        "device_id": "dev_demo_001",
        "date": day.isoformat(),
        "schema_version": "2026-07-04",
        "feature_groups": {
            "keystroke": {
                "flight_time_median_ms": 120.0 + offset,
                "typing_speed_keys_per_min": 180.0 - offset,
            },
            "linguistic": {
                "idea_density": 0.42 - (offset / 1000),
                "semantic_coherence": 0.76 - (offset / 1000),
            },
            "mouse": {
                "movement_speed_mean": 420.0,
                "path_efficiency": 0.74,
            },
            "usage": {
                "active_minutes": 96.0,
                "session_count": 4.0,
            },
        },
        "quality": {"usable_day": True, "session_count": 4, "source": "test"},
    }


def _client(
    repository: InMemoryDetectionRepository,
    directory: InMemoryCaregiverDirectory | None = None,
) -> TestClient:
    app = create_app()
    app.dependency_overrides[_repository] = lambda: repository
    if directory is not None:
        app.dependency_overrides[_caregiver_directory] = lambda: directory
    return TestClient(app)


def _consenting_directory(consent: bool = True) -> InMemoryCaregiverDirectory:
    directory = InMemoryCaregiverDirectory()
    directory.upsert(
        CaregiverMapping(
            user_id="usr_demo_001",
            caregiver_email="caregiver@example.test",
            display_name="Mum",
            consent=consent,
            dashboard_url="https://example.test/dashboard",
        )
    )
    return directory


def _drive_to_tier2(client: TestClient) -> None:
    start = date(2026, 7, 1)
    for index in range(14):
        client.post("/v1/ingest/daily-features", json=_payload(start + timedelta(days=index)))
    for index in range(14, 19):
        client.post(
            "/v1/ingest/daily-features",
            json=_payload(start + timedelta(days=index), shifted=True),
        )


@pytest.mark.api
@pytest.mark.privacy
def test_ingest_rejects_prohibited_raw_content_fields() -> None:
    client = _client(InMemoryDetectionRepository())
    payload = _payload(date(2026, 7, 1))
    payload["raw_text"] = "private words"

    response = client.post("/v1/ingest/daily-features", json=payload)

    assert response.status_code == 422
    assert "private words" not in response.text


@pytest.mark.api
@pytest.mark.detection
def test_ingest_persists_detection_and_dashboard_summary() -> None:
    repository = InMemoryDetectionRepository()
    client = _client(repository)
    start = date(2026, 7, 1)

    response = None
    for index in range(14):
        response = client.post(
            "/v1/ingest/daily-features", json=_payload(start + timedelta(days=index))
        )
    assert response is not None
    assert response.status_code == 200
    assert response.json()["detection"]["alert_tier"] == "tier_0"

    for index in range(14, 19):
        response = client.post(
            "/v1/ingest/daily-features",
            json=_payload(start + timedelta(days=index), shifted=True),
        )
    assert response is not None
    assert response.status_code == 200
    assert response.json()["detection"]["alert_tier"] == "tier_2"

    dashboard = client.get("/v1/users/usr_demo_001/dashboard")

    assert dashboard.status_code == 200
    body = dashboard.json()
    assert body["current_tier"] == "tier_2"
    assert body["overall_label"] == "Overall steadiness"
    assert body["trend_points"]
    assert {summary["label"] for summary in body["feature_group_summaries"]} >= {
        "Typing rhythm",
        "Writing clarity",
        "Mouse steadiness",
        "Routine shape",
    }


@pytest.mark.api
@pytest.mark.detection
@pytest.mark.notifications
def test_ingest_schedules_tier2_alert_for_consenting_caregiver() -> None:
    client = _client(InMemoryDetectionRepository(), _consenting_directory(consent=True))

    with patch("app.notifications.alerting.publish_tier2_alert") as publish_mock:
        _drive_to_tier2(client)

    publish_mock.assert_called_once()
    event = publish_mock.call_args.kwargs["event"]
    assert event.user_id == "usr_demo_001"
    assert event.caregiver_email == "caregiver@example.test"
    assert event.dedup_key.startswith("usr_demo_001:tier_2:")


@pytest.mark.api
@pytest.mark.notifications
def test_ingest_does_not_schedule_tier2_alert_without_consent() -> None:
    client = _client(InMemoryDetectionRepository(), _consenting_directory(consent=False))

    with patch("app.notifications.alerting.publish_tier2_alert") as publish_mock:
        _drive_to_tier2(client)

    publish_mock.assert_not_called()


@pytest.mark.api
@pytest.mark.notifications
def test_ingest_does_not_schedule_tier2_alert_without_mapping() -> None:
    client = _client(InMemoryDetectionRepository(), InMemoryCaregiverDirectory())

    with patch("app.notifications.alerting.publish_tier2_alert") as publish_mock:
        _drive_to_tier2(client)

    publish_mock.assert_not_called()


@pytest.mark.api
@pytest.mark.privacy
def test_ingest_does_not_log_raw_payload(caplog: pytest.LogCaptureFixture) -> None:
    client = _client(InMemoryDetectionRepository())
    caplog.set_level("INFO")

    response = client.post("/v1/ingest/daily-features", json=_payload(date(2026, 7, 1)))

    assert response.status_code == 200
    assert "flight_time_median_ms" not in caplog.text
