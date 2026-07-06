import logging
import smtplib
from email.message import EmailMessage
from importlib import import_module
from typing import Any, Protocol, cast

from app.config import Settings

logger = logging.getLogger(__name__)


class EmailProvider(Protocol):
    """Narrow send seam so swapping providers is a config change, not a code change."""

    def send(self, *, to: str, subject: str, html_body: str) -> None: ...


class SesClient(Protocol):
    def send_email(self, **kwargs: Any) -> Any: ...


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


class AmazonSesProvider:
    """Transactional send via Amazon SES."""

    def __init__(self, sender: str, region: str, ses_client: SesClient | None = None) -> None:
        self._sender = sender
        self._region = region
        self._ses_client = ses_client or self._build_client(region)

    def _build_client(self, region: str) -> SesClient:
        boto3 = cast(Any, import_module("boto3"))
        return cast(SesClient, boto3.client("ses", region_name=region))

    def send(self, *, to: str, subject: str, html_body: str) -> None:
        self._ses_client.send_email(
            Source=self._sender,
            Destination={"ToAddresses": [to]},
            Message={
                "Subject": {"Data": subject, "Charset": "UTF-8"},
                "Body": {
                    "Text": {
                        "Data": "This email requires an HTML-capable email client to view.",
                        "Charset": "UTF-8",
                    },
                    "Html": {"Data": html_body, "Charset": "UTF-8"},
                },
            },
        )


class CompositeEmailProvider:
    """Sends via a primary provider and best-effort-mirrors to secondary sinks.

    Used to keep a Mailpit copy of real (e.g. SES) sends so developers can inspect
    every outgoing caregiver email. The primary send is authoritative and may raise;
    mirror failures are logged and swallowed so a down dev sink never blocks real
    caregiver delivery.
    """

    def __init__(self, primary: EmailProvider, mirrors: list[EmailProvider]) -> None:
        self._primary = primary
        self._mirrors = mirrors

    def send(self, *, to: str, subject: str, html_body: str) -> None:
        for mirror in self._mirrors:
            try:
                mirror.send(to=to, subject=subject, html_body=html_body)
            except Exception:  # dev-sink copy is best-effort; never break the real send
                logger.warning("email_mirror_failed", extra={"mirror": type(mirror).__name__})
        self._primary.send(to=to, subject=subject, html_body=html_body)


def _build_primary_provider(settings: Settings) -> EmailProvider:
    match settings.email_provider:
        case "mailpit":
            return MailpitSmtpProvider(
                host=settings.email_smtp_host,
                port=settings.email_smtp_port,
                sender=settings.email_from,
            )
        case "ses":
            return AmazonSesProvider(
                sender=settings.email_from,
                region=settings.email_aws_region,
            )
        case _:
            raise ValueError(f"Unknown EMAIL_PROVIDER: {settings.email_provider}")


def get_email_provider(settings: Settings) -> EmailProvider:
    primary = _build_primary_provider(settings)

    # Mirror real sends into Mailpit for developer visibility when explicitly enabled.
    # A no-op when the primary already is Mailpit (no point copying to itself).
    if settings.email_mirror_to_mailpit and settings.email_provider != "mailpit":
        mirror = MailpitSmtpProvider(
            host=settings.email_smtp_host,
            port=settings.email_smtp_port,
            sender=settings.email_from,
        )
        return CompositeEmailProvider(primary=primary, mirrors=[mirror])

    return primary
