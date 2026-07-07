import logging
from dataclasses import dataclass

from app.config import Settings
from app.notifications.provider import get_email_provider
from app.notifications.renderer import render_tier2_alert

logger = logging.getLogger(__name__)


@dataclass
class EmailSendResult:
    sent: bool
    provider: str
    error: str | None = None


def send_tier2_alert(
    *,
    caregiver_email: str,
    user_id: str,
    dedup_key: str,
    display_name: str,
    duration_weeks: int,
    signal_labels: list[str],
    dashboard_url: str,
    settings: Settings,
) -> EmailSendResult:
    """Renders and sends the Tier 2 caregiver alert.

    This is the seam future detection code should call once real user/caregiver/consent
    data exists, per the hackathon architecture's "one seam to protect" (publish_alert).
    Never raises: failures are reported in the result so callers (e.g. a live demo route)
    can degrade gracefully instead of surfacing a 500.
    """
    # Rendering and provider construction are inside the try on purpose: a bad
    # template or a misconfigured EMAIL_PROVIDER must be reported in the result,
    # not raised. Callers (e.g. the alert publisher) rely on this to avoid
    # leaving a reserved dedup key stranded when setup fails.
    try:
        subject, html_body = render_tier2_alert(
            display_name=display_name,
            duration_weeks=duration_weeks,
            signal_labels=signal_labels,
            dashboard_url=dashboard_url,
            include_review_context=settings.email_provider == "mailpit",
            review_user_id=user_id,
            review_caregiver_email=caregiver_email,
            review_dedup_key=dedup_key,
        )
        provider = get_email_provider(settings)
        provider.send(to=caregiver_email, subject=subject, html_body=html_body)
    except Exception as exc:  # reported to caller; never log the caregiver address
        logger.warning(
            "tier2_alert_send_failed",
            extra={"provider": settings.email_provider},
        )
        return EmailSendResult(sent=False, provider=settings.email_provider, error=str(exc))

    logger.info("tier2_alert_sent", extra={"provider": settings.email_provider})
    return EmailSendResult(sent=True, provider=settings.email_provider, error=None)
