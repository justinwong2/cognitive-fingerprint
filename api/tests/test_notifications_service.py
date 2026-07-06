from unittest.mock import patch

import pytest

from app.config import Settings
from app.notifications.service import send_tier2_alert


@pytest.mark.notifications
def test_send_tier2_alert_reports_success() -> None:
    settings = Settings(email_provider="mailpit")

    with patch("app.notifications.service.get_email_provider") as get_provider:
        provider = get_provider.return_value

        result = send_tier2_alert(
            caregiver_email="caregiver@example.test",
            display_name="Mum",
            duration_weeks=6,
            signal_labels=["Typing rhythm"],
            dashboard_url="https://example.test/dashboard",
            settings=settings,
        )

        provider.send.assert_called_once()
        assert result.sent is True
        assert result.provider == "mailpit"
        assert result.error is None


@pytest.mark.notifications
def test_send_tier2_alert_reports_failure_without_raising() -> None:
    settings = Settings(email_provider="mailpit")

    with patch("app.notifications.service.get_email_provider") as get_provider:
        provider = get_provider.return_value
        provider.send.side_effect = RuntimeError("smtp connection refused")

        result = send_tier2_alert(
            caregiver_email="caregiver@example.test",
            display_name="Mum",
            duration_weeks=6,
            signal_labels=["Typing rhythm"],
            dashboard_url="https://example.test/dashboard",
            settings=settings,
        )

        assert result.sent is False
        assert result.provider == "mailpit"
        assert result.error == "smtp connection refused"


@pytest.mark.notifications
def test_send_tier2_alert_reports_failure_when_provider_misconfigured() -> None:
    # An unknown EMAIL_PROVIDER makes get_email_provider raise; send_tier2_alert
    # must report it in the result, not propagate (its "never raises" contract).
    settings = Settings(email_provider="bogus")

    result = send_tier2_alert(
        caregiver_email="caregiver@example.test",
        display_name="Mum",
        duration_weeks=6,
        signal_labels=["Typing rhythm"],
        dashboard_url="https://example.test/dashboard",
        settings=settings,
    )

    assert result.sent is False
    assert result.provider == "bogus"


@pytest.mark.notifications
def test_send_tier2_alert_never_logs_caregiver_email(caplog: pytest.LogCaptureFixture) -> None:
    settings = Settings(email_provider="mailpit")
    caplog.set_level("INFO")

    with patch("app.notifications.service.get_email_provider") as get_provider:
        get_provider.return_value.send.return_value = None

        send_tier2_alert(
            caregiver_email="secret-caregiver@example.test",
            display_name="Mum",
            duration_weeks=6,
            signal_labels=["Typing rhythm"],
            dashboard_url="https://example.test/dashboard",
            settings=settings,
        )

    assert "secret-caregiver@example.test" not in caplog.text
