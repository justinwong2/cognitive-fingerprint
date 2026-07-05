import json
from unittest.mock import patch

import httpx
import pytest

from app.config import Settings
from app.notifications.provider import (
    MailpitSmtpProvider,
    PostmarkProvider,
    get_email_provider,
)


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
def test_postmark_provider_sends_expected_request() -> None:
    captured: dict[str, httpx.Request] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["request"] = request
        return httpx.Response(200, json={"MessageID": "abc"})

    client = httpx.Client(transport=httpx.MockTransport(handler))
    provider = PostmarkProvider(
        api_key="test-token", sender="alerts@cognitive-fingerprint.local", http_client=client
    )

    provider.send(to="caregiver@example.test", subject="Subject line", html_body="<p>hi</p>")

    request = captured["request"]
    assert str(request.url) == "https://api.postmarkapp.com/email"
    assert request.headers["X-Postmark-Server-Token"] == "test-token"
    body = json.loads(request.content)
    assert body["To"] == "caregiver@example.test"
    assert body["From"] == "alerts@cognitive-fingerprint.local"
    assert body["Subject"] == "Subject line"
    assert body["HtmlBody"] == "<p>hi</p>"
    assert body["MessageStream"] == "outbound"


@pytest.mark.notifications
def test_postmark_provider_raises_on_error_response() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(422, json={"ErrorCode": 300, "Message": "invalid"})

    client = httpx.Client(transport=httpx.MockTransport(handler))
    provider = PostmarkProvider(
        api_key="test-token", sender="alerts@cognitive-fingerprint.local", http_client=client
    )

    with pytest.raises(httpx.HTTPStatusError):
        provider.send(to="caregiver@example.test", subject="Subject line", html_body="<p>hi</p>")


@pytest.mark.notifications
def test_get_email_provider_dispatches_by_setting() -> None:
    mailpit_settings = Settings(email_provider="mailpit")
    assert isinstance(get_email_provider(mailpit_settings), MailpitSmtpProvider)

    postmark_settings = Settings(email_provider="postmark", email_api_key="key")
    assert isinstance(get_email_provider(postmark_settings), PostmarkProvider)


@pytest.mark.notifications
def test_get_email_provider_rejects_unimplemented_and_unknown_providers() -> None:
    with pytest.raises(NotImplementedError):
        get_email_provider(Settings(email_provider="resend"))

    with pytest.raises(ValueError):
        get_email_provider(Settings(email_provider="carrier-pigeon"))
