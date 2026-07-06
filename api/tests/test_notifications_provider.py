from unittest.mock import patch

import pytest

from app.config import Settings
from app.notifications.provider import (
    AmazonSesProvider,
    CompositeEmailProvider,
    MailpitSmtpProvider,
    get_email_provider,
)


class _RecordingProvider:
    def __init__(self, *, fail: bool = False) -> None:
        self.calls: list[dict[str, str]] = []
        self._fail = fail

    def send(self, *, to: str, subject: str, html_body: str) -> None:
        self.calls.append({"to": to, "subject": subject, "html_body": html_body})
        if self._fail:
            raise RuntimeError("provider down")


@pytest.mark.notifications
def test_mailpit_provider_sends_via_plain_smtp_no_auth() -> None:
    provider = MailpitSmtpProvider(
        host="localhost", port=1025, sender="alerts@cognitive-fingerprint.local"
    )

    with patch("app.notifications.provider.smtplib.SMTP") as smtp_cls:
        smtp_client = smtp_cls.return_value.__enter__.return_value

        provider.send(to="caregiver@example.test", subject="Subject line", html_body="<p>hi</p>")

        smtp_cls.assert_called_once_with("localhost", 1025)
        smtp_client.send_message.assert_called_once()
        smtp_client.starttls.assert_not_called()
        smtp_client.login.assert_not_called()

        sent_message = smtp_client.send_message.call_args.args[0]
        assert sent_message["From"] == "alerts@cognitive-fingerprint.local"
        assert sent_message["To"] == "caregiver@example.test"
        assert sent_message["Subject"] == "Subject line"
        assert "<p>hi</p>" in sent_message.get_body(preferencelist=("html",)).get_content()


@pytest.mark.notifications
def test_amazon_ses_provider_sends_expected_request() -> None:
    class FakeSesClient:
        def __init__(self) -> None:
            self.request: dict[str, object] | None = None

        def send_email(self, **kwargs: object) -> dict[str, object]:
            self.request = kwargs
            return {"MessageId": "abc"}

    ses_client = FakeSesClient()
    provider = AmazonSesProvider(
        sender="alerts@example.com",
        region="ap-southeast-1",
        ses_client=ses_client,
    )

    provider.send(to="caregiver@example.test", subject="Subject line", html_body="<p>hi</p>")

    assert ses_client.request is not None
    assert ses_client.request["Source"] == "alerts@example.com"
    assert ses_client.request["Destination"] == {"ToAddresses": ["caregiver@example.test"]}
    message = ses_client.request["Message"]
    assert isinstance(message, dict)
    assert message["Subject"] == {"Data": "Subject line", "Charset": "UTF-8"}
    assert message["Body"] == {
        "Text": {
            "Data": "This email requires an HTML-capable email client to view.",
            "Charset": "UTF-8",
        },
        "Html": {"Data": "<p>hi</p>", "Charset": "UTF-8"},
    }


@pytest.mark.notifications
def test_get_email_provider_dispatches_by_setting() -> None:
    mailpit_settings = Settings(email_provider="mailpit")
    assert isinstance(get_email_provider(mailpit_settings), MailpitSmtpProvider)

    ses_settings = Settings(
        email_provider="ses",
        email_from="alerts@example.com",
        email_aws_region="ap-southeast-1",
    )
    assert isinstance(get_email_provider(ses_settings), AmazonSesProvider)


@pytest.mark.notifications
def test_get_email_provider_rejects_unknown_providers() -> None:
    with pytest.raises(ValueError):
        get_email_provider(Settings(email_provider="resend"))


@pytest.mark.notifications
def test_composite_provider_sends_to_primary_and_mirrors() -> None:
    primary = _RecordingProvider()
    mirror = _RecordingProvider()
    provider = CompositeEmailProvider(primary=primary, mirrors=[mirror])

    provider.send(to="caregiver@example.test", subject="Subject line", html_body="<p>hi</p>")

    assert len(primary.calls) == 1
    assert len(mirror.calls) == 1
    assert primary.calls[0]["to"] == "caregiver@example.test"
    assert mirror.calls[0]["html_body"] == "<p>hi</p>"


@pytest.mark.notifications
def test_composite_provider_swallows_mirror_failure_but_still_sends_primary() -> None:
    primary = _RecordingProvider()
    failing_mirror = _RecordingProvider(fail=True)
    provider = CompositeEmailProvider(primary=primary, mirrors=[failing_mirror])

    # A broken dev sink must not break real caregiver delivery.
    provider.send(to="caregiver@example.test", subject="Subject line", html_body="<p>hi</p>")

    assert len(primary.calls) == 1


@pytest.mark.notifications
def test_composite_provider_propagates_primary_failure() -> None:
    failing_primary = _RecordingProvider(fail=True)
    mirror = _RecordingProvider()
    provider = CompositeEmailProvider(primary=failing_primary, mirrors=[mirror])

    with pytest.raises(RuntimeError):
        provider.send(to="caregiver@example.test", subject="Subject line", html_body="<p>hi</p>")

    # Mirror still received its copy before the authoritative send failed.
    assert len(mirror.calls) == 1


@pytest.mark.notifications
def test_get_email_provider_mirrors_ses_to_mailpit_when_enabled() -> None:
    settings = Settings(
        email_provider="ses",
        email_from="alerts@example.com",
        email_aws_region="ap-southeast-1",
        email_mirror_to_mailpit=True,
    )

    provider = get_email_provider(settings)

    assert isinstance(provider, CompositeEmailProvider)
    assert isinstance(provider._primary, AmazonSesProvider)
    assert isinstance(provider._mirrors[0], MailpitSmtpProvider)


@pytest.mark.notifications
def test_get_email_provider_does_not_mirror_mailpit_to_itself() -> None:
    settings = Settings(email_provider="mailpit", email_mirror_to_mailpit=True)

    # Mirroring Mailpit into Mailpit would be pointless; expect the plain provider.
    assert isinstance(get_email_provider(settings), MailpitSmtpProvider)
