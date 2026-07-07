"""Caregiver-sharing disclosure shown to the monitored person.

Shared by self-status and the user dashboard so every self-view answers "was a
caregiver actually told?" with the same episode-level truth the alert
publisher's dedup store records.
"""

from __future__ import annotations

import logging
from datetime import date

from pydantic import BaseModel, ConfigDict

from app.config import Settings
from app.detection.types import DetectionResult, Tier
from app.notifications.alerting import build_tier2_alert_event
from app.notifications.caregivers import get_caregiver_directory
from app.notifications.publisher import get_alert_dedup_repository

logger = logging.getLogger(__name__)


class CaregiverDisclosure(BaseModel):
    """What the user is told about caregiver sharing, in the desktop self-view.

    ``shared`` is true only once a Tier 2 alert email for the current episode has
    actually been sent. ``display_name`` is the plain caregiver-facing name (e.g.
    "Mum"); it is never a raw account identifier and is null when nothing was shared.
    """

    shared: bool
    display_name: str | None = None

    model_config = ConfigDict(extra="forbid")


def resolve_disclosure(
    *,
    result: DetectionResult,
    user_id: str,
    observed_on: date,
    settings: Settings,
) -> CaregiverDisclosure:
    """Tell the user whether a caregiver was actually notified for this episode.

    Only discloses when the person consented AND a Tier 2 email for the current
    episode has been recorded as sent. This mirrors the alert publisher's dedup key
    so the self-view and the caregiver email agree about the same episode.
    """
    not_shared = CaregiverDisclosure(shared=False, display_name=None)
    if result.tier != Tier.TIER_2:
        return not_shared

    # Disclosure is best-effort: a caregiver-directory or dedup-store failure must
    # never break the user's own tier readback. Default to "not shared" and log
    # coarsely so the self-view degrades safely instead of returning a 500.
    try:
        mapping = get_caregiver_directory(settings).get(user_id)
        if mapping is None or not mapping.consent:
            return not_shared

        event = build_tier2_alert_event(
            result=result,
            user_id=user_id,
            observed_on=observed_on,
            mapping=mapping,
        )
        record = get_alert_dedup_repository(settings).get(event.dedup_key)
    except Exception:  # never surface caregiver-subsystem errors on the self-view
        logger.warning("self_status_disclosure_unavailable", extra={"user_id": user_id})
        return not_shared

    if record is None or record.status != "sent":
        return not_shared

    return CaregiverDisclosure(shared=True, display_name=mapping.display_name)


__all__ = ["CaregiverDisclosure", "resolve_disclosure"]
