from __future__ import annotations

import logging
from dataclasses import dataclass

from app.config import Settings
from app.notifications.provider import get_email_provider
from app.notifications.renderer import _env

logger = logging.getLogger(__name__)


def build_invite_subject(display_name: str) -> str:
    return f"{display_name} has invited you to their steadiness check-in"


def render_caregiver_invite(*, display_name: str, magic_link_url: str) -> tuple[str, str]:
    """Render the caregiver invite email. Returns (subject, html_body)."""
    template = _env.get_template("caregiver_invite.html")
    html_body = template.render(display_name=display_name, magic_link_url=magic_link_url)
    return build_invite_subject(display_name), html_body


@dataclass
class InviteSendResult:
    sent: bool
    provider: str
    error: str | None = None


def send_caregiver_invite(
    *,
    caregiver_email: str,
    display_name: str,
    magic_link_url: str,
    settings: Settings,
) -> InviteSendResult:
    """Render and send the caregiver invite. Never raises; the caregiver address is never logged."""
    try:
        subject, html_body = render_caregiver_invite(
            display_name=display_name,
            magic_link_url=magic_link_url,
        )
        provider = get_email_provider(settings)
        provider.send(to=caregiver_email, subject=subject, html_body=html_body)
    except Exception as exc:  # reported to caller; never log the caregiver address
        logger.warning("caregiver_invite_send_failed", extra={"provider": settings.email_provider})
        return InviteSendResult(sent=False, provider=settings.email_provider, error=str(exc))

    logger.info("caregiver_invite_sent", extra={"provider": settings.email_provider})
    return InviteSendResult(sent=True, provider=settings.email_provider, error=None)
