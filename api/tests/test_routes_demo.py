from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.main import create_app
from app.notifications.caregivers import InMemoryCaregiverDirectory
from app.routes.demo import _caregiver_directory

VALID_PAYLOAD = {"caregiver_email": "caregiver@example.com"}


def _client_with_settings(**overrides: object) -> TestClient:
    app = create_app()
    settings = Settings(
        demo_mode=True,
        feature_demo_drift=True,
        email_provider="mailpit",
        **overrides,  # type: ignore[arg-type]
    )
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[_caregiver_directory] = lambda: InMemoryCaregiverDirectory()
    return TestClient(app)


@pytest.mark.api
def test_send_tier2_alert_returns_404_when_demo_mode_disabled() -> None:
    app = create_app()
    settings = Settings(demo_mode=False, feature_demo_drift=True)
    app.dependency_overrides[get_settings] = lambda: settings
    client = TestClient(app)

    response = client.post("/v1/demo/send-tier2-alert", json=VALID_PAYLOAD)

    assert response.status_code == 404


@pytest.mark.api
def test_send_tier2_alert_returns_404_when_feature_flag_disabled() -> None:
    app = create_app()
    settings = Settings(demo_mode=True, feature_demo_drift=False)
    app.dependency_overrides[get_settings] = lambda: settings
    client = TestClient(app)

    response = client.post("/v1/demo/send-tier2-alert", json=VALID_PAYLOAD)

    assert response.status_code == 404


@pytest.mark.api
def test_send_tier2_alert_schedules_background_publish_when_enabled() -> None:
    client = _client_with_settings()

    with patch("app.routes.demo.publish_tier2_alert") as publish_mock:
        response = client.post("/v1/demo/send-tier2-alert", json=VALID_PAYLOAD)

    assert response.status_code == 200
    assert response.json() == {
        "accepted": True,
        "provider": "mailpit",
        "dedup_key": "usr_demo_001:tier_2:demo",
    }
    publish_mock.assert_called_once()
    event = publish_mock.call_args.kwargs["event"]
    assert event.user_id == "usr_demo_001"
    assert event.caregiver_email == "caregiver@example.com"
    assert event.dedup_key == "usr_demo_001:tier_2:demo"


@pytest.mark.api
def test_send_tier2_alert_rejects_invalid_email() -> None:
    client = _client_with_settings()

    response = client.post("/v1/demo/send-tier2-alert", json={"caregiver_email": "not-an-email"})

    assert response.status_code == 422


@pytest.mark.api
def test_send_weekly_digest_returns_404_when_demo_mode_disabled() -> None:
    app = create_app()
    settings = Settings(demo_mode=False, feature_demo_drift=True)
    app.dependency_overrides[get_settings] = lambda: settings
    client = TestClient(app)

    response = client.post("/v1/demo/send-weekly-digest", json={"user_email": "user@example.com"})

    assert response.status_code == 404


@pytest.mark.api
def test_send_weekly_digest_schedules_background_send_when_enabled() -> None:
    client = _client_with_settings()

    with patch("app.routes.demo.send_weekly_digest") as send_mock:
        response = client.post(
            "/v1/demo/send-weekly-digest",
            json={
                "user_email": "user@example.com",
                "display_name": "Mum",
                "tier": "tier_1",
                "duration_weeks": 2,
                "signal_labels": ["Typing rhythm"],
                "caregiver_display_name": "Alex",
            },
        )

    assert response.status_code == 200
    assert response.json() == {"accepted": True, "provider": "mailpit"}
    send_mock.assert_called_once()
    assert send_mock.call_args.kwargs["user_email"] == "user@example.com"
    assert send_mock.call_args.kwargs["tier"] == "tier_1"
    assert send_mock.call_args.kwargs["caregiver_display_name"] == "Alex"


@pytest.mark.api
def test_send_weekly_digest_rejects_invalid_email() -> None:
    client = _client_with_settings()

    response = client.post("/v1/demo/send-weekly-digest", json={"user_email": "not-an-email"})

    assert response.status_code == 422


@pytest.mark.api
@pytest.mark.privacy
def test_send_weekly_digest_never_logs_user_email(caplog: pytest.LogCaptureFixture) -> None:
    client = _client_with_settings()
    caplog.set_level("INFO")

    with patch("app.routes.demo.send_weekly_digest"):
        client.post(
            "/v1/demo/send-weekly-digest",
            json={"user_email": "secret-user@example.com"},
        )

    assert "secret-user@example.com" not in caplog.text


@pytest.mark.api
def test_inject_drift_reaches_tier_2() -> None:
    client = _client_with_settings()

    response = client.post("/v1/demo/inject-drift", json={})

    assert response.status_code == 200
    body = response.json()
    assert body["final_tier"] == "tier_2"
    assert "tier_2" in body["tier_sequence"]
    assert body["composite_z"] >= 2.0
    # No caregiver registered in this client, so nothing is sent.
    assert body["alert_scheduled"] is False


@pytest.mark.api
@pytest.mark.parametrize("path", ["/v1/demo/inject-drift", "/v1/demo/inject-holiday-dip"])
def test_inject_endpoints_return_404_when_demo_disabled(path: str) -> None:
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: Settings(demo_mode=False)
    client = TestClient(app)

    response = client.post(path, json={})

    assert response.status_code == 404


@pytest.mark.api
@pytest.mark.detection
def test_inject_holiday_dip_never_escalates_to_tier_2() -> None:
    client = _client_with_settings()

    response = client.post("/v1/demo/inject-holiday-dip", json={})

    assert response.status_code == 200
    body = response.json()
    assert body["reached_tier_2"] is False
    assert body["final_tier"] == "tier_0"
    assert "tier_2" not in body["tier_sequence"]


@pytest.mark.api
@pytest.mark.notifications
def test_register_caregiver_then_inject_drift_schedules_alert() -> None:
    # Share one directory across both demo calls so the mapping registered in the
    # first request is visible to the auto-trigger in the second.
    directory = InMemoryCaregiverDirectory()
    app = create_app()
    settings = Settings(demo_mode=True, feature_demo_drift=True)
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[_caregiver_directory] = lambda: directory
    client = TestClient(app)

    registered = client.post(
        "/v1/demo/register-caregiver",
        json={"caregiver_email": "caregiver@example.com", "consent": True},
    )
    assert registered.status_code == 200
    assert registered.json()["consent"] is True

    with patch("app.notifications.alerting.publish_tier2_alert") as publish_mock:
        response = client.post("/v1/demo/inject-drift", json={})

    assert response.status_code == 200
    assert response.json()["alert_scheduled"] is True
    publish_mock.assert_called_once()


@pytest.mark.api
def test_register_caregiver_returns_404_when_demo_disabled() -> None:
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: Settings(demo_mode=False)
    client = TestClient(app)

    response = client.post(
        "/v1/demo/register-caregiver",
        json={"caregiver_email": "caregiver@example.com"},
    )

    assert response.status_code == 404


@pytest.mark.api
@pytest.mark.privacy
def test_send_tier2_alert_never_logs_caregiver_email(caplog: pytest.LogCaptureFixture) -> None:
    client = _client_with_settings()
    caplog.set_level("INFO")

    with patch("app.routes.demo.publish_tier2_alert"):
        client.post(
            "/v1/demo/send-tier2-alert",
            json={"caregiver_email": "secret-caregiver@example.com"},
        )

    assert "secret-caregiver@example.com" not in caplog.text
