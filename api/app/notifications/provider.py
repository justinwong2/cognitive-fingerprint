import smtplib
from email.message import EmailMessage
from typing import Protocol

import httpx

from app.config import Settings

POSTMARK_SEND_URL = "https://api.postmarkapp.com/email"


class EmailProvider(Protocol):
    """Narrow send seam so swapping providers is a config change, not a code change."""

    def send(self, *, to: str, subject: str, html_body: str) -> None: ...


class MailpitSmtpProvider:
    """Plain SMTP send for the local Mailpit dev sink. No auth, no TLS."""

    def __init__(self, host: str, port: int, sender: str) -> None:
        self._host = host
        self._port = port
        self._sender = sender

    def send(self, *, to: str, subject: str, html_body: str) -> None:
        message = EmailMessage()
        message["From"] = self._sender
        message["To"] = to
        message["Subject"] = subject
        message.set_content("This email requires an HTML-capable email client to view.")
        message.add_alternative(html_body, subtype="html")

        with smtplib.SMTP(self._host, self._port) as client:
            client.send_message(message)


class PostmarkProvider:
    """Transactional send via the Postmark HTTP API."""

    def __init__(self, api_key: str, sender: str, http_client: httpx.Client | None = None) -> None:
        self._api_key = api_key
        self._sender = sender
        self._http_client = http_client or httpx.Client()

    def send(self, *, to: str, subject: str, html_body: str) -> None:
        response = self._http_client.post(
            POSTMARK_SEND_URL,
            headers={
                "X-Postmark-Server-Token": self._api_key,
                "Accept": "application/json",
                "Content-Type": "application/json",
            },
            json={
                "From": self._sender,
                "To": to,
                "Subject": subject,
                "HtmlBody": html_body,
                "MessageStream": "outbound",
            },
        )
        response.raise_for_status()


def get_email_provider(settings: Settings) -> EmailProvider:
    match settings.email_provider:
        case "mailpit":
            return MailpitSmtpProvider(
                host=settings.email_smtp_host,
                port=settings.email_smtp_port,
                sender=settings.email_from,
            )
        case "postmark":
            return PostmarkProvider(api_key=settings.email_api_key, sender=settings.email_from)
        case "resend" | "ses":
            raise NotImplementedError(
                f"Email provider '{settings.email_provider}' is not yet implemented."
            )
        case _:
            raise ValueError(f"Unknown EMAIL_PROVIDER: {settings.email_provider}")
