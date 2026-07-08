from unittest.mock import patch

import pytest

from app.config import Settings
from app.notifications.digest import (
    build_weekly_digest_subject,
    render_weekly_digest,
    send_weekly_digest,
)
from app.notifications.renderer import BANNED_WORDS


@pytest.mark.notifications
def test_weekly_digest_subject_matches_expected_pattern() -> None:
    assert build_weekly_digest_subject("Mum") == "Mum's weekly steadiness check-in"


@pytest.mark.notifications
def test_weekly_digest_steady_copy_includes_consent_reminder() -> None:
    subject, html_body = render_weekly_digest(
        display_name="Mum",
        dashboard_url="https://example.test/dashboard",
        caregiver_display_name="Alex",
    )

    assert subject == "Mum's weekly steadiness check-in"
    assert "Your week looked steady" in html_body
    assert "Alex can view your shared dashboard" in html_body
    assert 'href="https://example.test/dashboard"' in html_body
    assert "{{" not in html_body


@pytest.mark.notifications
def test_weekly_digest_tier1_copy_is_soft_and_non_diagnostic() -> None:
    _, html_body = render_weekly_digest(
        display_name="Mum",
        dashboard_url="https://example.test/dashboard",
        tier="tier_1",
        duration_weeks=2,
        signal_labels=["Typing rhythm", "Mouse steadiness"],
    )

    lowered = html_body.lower()
    assert "typing rhythm and mouse steadiness" in lowered
    assert "this is often nothing" in lowered
    assert "conclusive" not in lowered
    for word in BANNED_WORDS:
        if word == "cognitive":
            continue
        assert word not in lowered


@pytest.mark.notifications
def test_send_weekly_digest_reports_success() -> None:
    settings = Settings(email_provider="mailpit")

    with patch("app.notifications.digest.get_email_provider") as get_provider:
        provider = get_provider.return_value

        result = send_weekly_digest(
            user_email="user@example.test",
            display_name="Mum",
            dashboard_url="https://example.test/dashboard",
            settings=settings,
        )

    provider.send.assert_called_once()
    assert result.sent is True
    assert result.provider == "mailpit"
    assert result.error is None


@pytest.mark.notifications
def test_send_weekly_digest_reports_failure_without_raising() -> None:
    settings = Settings(email_provider="mailpit")

    with patch("app.notifications.digest.get_email_provider") as get_provider:
        provider = get_provider.return_value
        provider.send.side_effect = RuntimeError("smtp connection refused")

        result = send_weekly_digest(
            user_email="user@example.test",
            display_name="Mum",
            dashboard_url="https://example.test/dashboard",
            settings=settings,
        )

    assert result.sent is False
    assert result.provider == "mailpit"
    assert result.error == "smtp connection refused"


@pytest.mark.notifications
def test_send_weekly_digest_never_logs_user_email(caplog: pytest.LogCaptureFixture) -> None:
    settings = Settings(email_provider="mailpit")
    caplog.set_level("INFO")

    with patch("app.notifications.digest.get_email_provider") as get_provider:
        get_provider.return_value.send.return_value = None

        send_weekly_digest(
            user_email="secret-user@example.test",
            display_name="Mum",
            dashboard_url="https://example.test/dashboard",
            settings=settings,
        )

    assert "secret-user@example.test" not in caplog.text
