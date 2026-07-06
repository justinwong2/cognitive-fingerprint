from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Literal

from app.config import Settings
from app.notifications.provider import get_email_provider
from app.notifications.renderer import _env, _join_signal_labels

logger = logging.getLogger(__name__)

DigestTier = Literal["tier_0", "tier_1"]


@dataclass
class DigestSendResult:
    sent: bool
    provider: str
    error: str | None = None


def build_weekly_digest_subject(display_name: str) -> str:
    return f"{display_name}'s weekly steadiness check-in"


def _status_copy(
    *,
    tier: DigestTier,
    duration_weeks: int,
    signal_labels: list[str],
) -> tuple[str, str]:
    if tier == "tier_1":
        signals = _join_signal_labels(signal_labels or ["overall steadiness"])
        weeks = "week" if duration_weeks == 1 else "weeks"
        return (
            "A small pattern to keep an eye on",
            (
                f"Your {signals} has been a bit more variable than usual over the "
                f"past {duration_weeks} {weeks}. Nothing conclusive - just a soft "
                "note to stay aware of your own routine."
            ),
        )

    return (
        "Your week looked steady",
        "Your everyday computer-use patterns stayed close to your usual rhythm this week.",
    )


def render_weekly_digest(
    *,
    display_name: str,
    dashboard_url: str,
    tier: DigestTier = "tier_0",
    duration_weeks: int = 1,
    signal_labels: list[str] | None = None,
    caregiver_display_name: str | None = None,
) -> tuple[str, str]:
    """Render the weekly user digest email. Returns (subject, html_body)."""
    heading, body = _status_copy(
        tier=tier,
        duration_weeks=duration_weeks,
        signal_labels=signal_labels or [],
    )
    template = _env.get_template("weekly_digest.html")
    html_body = template.render(
        display_name=display_name,
        dashboard_url=dashboard_url,
        tier=tier,
        status_heading=heading,
        status_body=body,
        caregiver_display_name=caregiver_display_name,
    )
    return build_weekly_digest_subject(display_name), html_body


def send_weekly_digest(
    *,
    user_email: str,
    display_name: str,
    dashboard_url: str,
    settings: Settings,
    tier: DigestTier = "tier_0",
    duration_weeks: int = 1,
    signal_labels: list[str] | None = None,
    caregiver_display_name: str | None = None,
) -> DigestSendResult:
    """Render and send the weekly user digest. Never logs the user's email address."""
    try:
        subject, html_body = render_weekly_digest(
            display_name=display_name,
            dashboard_url=dashboard_url,
            tier=tier,
            duration_weeks=duration_weeks,
            signal_labels=signal_labels,
            caregiver_display_name=caregiver_display_name,
        )
        provider = get_email_provider(settings)
        provider.send(to=user_email, subject=subject, html_body=html_body)
    except Exception as exc:
        logger.warning("weekly_digest_send_failed", extra={"provider": settings.email_provider})
        return DigestSendResult(sent=False, provider=settings.email_provider, error=str(exc))

    logger.info("weekly_digest_sent", extra={"provider": settings.email_provider})
    return DigestSendResult(sent=True, provider=settings.email_provider, error=None)
