from __future__ import annotations

from unittest.mock import patch

import pytest

from app.config import Settings
from app.notifications.invite import render_caregiver_invite, send_caregiver_invite

MAGIC_LINK = "https://example.test/caregiver/tok_abc123"


@pytest.mark.notifications
def test_render_caregiver_invite_includes_link_and_name() -> None:
    subject, html = render_caregiver_invite(display_name="Mum", magic_link_url=MAGIC_LINK)

    assert "Mum" in subject
    assert MAGIC_LINK in html
    assert "Mum" in html


@pytest.mark.notifications
@pytest.mark.privacy
def test_invite_copy_stays_non_diagnostic() -> None:
    _, html = render_caregiver_invite(display_name="Mum", magic_link_url=MAGIC_LINK)
    lowered = html.lower()

    assert "not a diagnosis" in lowered
    for banned in ("dementia", "cognitive decline", "impairment"):
        assert banned not in lowered


@pytest.mark.notifications
def test_send_caregiver_invite_reports_success() -> None:
    settings = Settings(email_provider="mailpit")

    with patch("app.notifications.invite.get_email_provider") as get_provider:
        provider = get_provider.return_value

        result = send_caregiver_invite(
            caregiver_email="caregiver@example.test",
            display_name="Mum",
            magic_link_url=MAGIC_LINK,
            settings=settings,
        )

        provider.send.assert_called_once()
        assert result.sent is True
        assert result.provider == "mailpit"


@pytest.mark.notifications
def test_send_caregiver_invite_reports_failure_without_raising() -> None:
    settings = Settings(email_provider="mailpit")

    with patch("app.notifications.invite.get_email_provider") as get_provider:
        get_provider.return_value.send.side_effect = RuntimeError("smtp down")

        result = send_caregiver_invite(
            caregiver_email="caregiver@example.test",
            display_name="Mum",
            magic_link_url=MAGIC_LINK,
            settings=settings,
        )

        assert result.sent is False
        assert result.error == "smtp down"


@pytest.mark.notifications
@pytest.mark.privacy
def test_send_caregiver_invite_never_logs_caregiver_email(
    caplog: pytest.LogCaptureFixture,
) -> None:
    settings = Settings(email_provider="mailpit")
    caplog.set_level("INFO")

    with patch("app.notifications.invite.get_email_provider") as get_provider:
        get_provider.return_value.send.return_value = None

        send_caregiver_invite(
            caregiver_email="secret-caregiver@example.test",
            display_name="Mum",
            magic_link_url=MAGIC_LINK,
            settings=settings,
        )

    assert "secret-caregiver@example.test" not in caplog.text
