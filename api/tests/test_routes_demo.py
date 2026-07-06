from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.main import create_app

VALID_PAYLOAD = {"caregiver_email": "caregiver@example.com"}


def _client_with_settings(**overrides: object) -> TestClient:
    app = create_app()
    settings = Settings(demo_mode=True, feature_demo_drift=True, **overrides)  # type: ignore[arg-type]
    app.dependency_overrides[get_settings] = lambda: settings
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
