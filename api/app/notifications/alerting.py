from __future__ import annotations

import logging
from datetime import date

from fastapi import BackgroundTasks

from app.config import Settings
from app.detection.types import DetectionResult, Tier
from app.notifications.caregivers import CaregiverDirectory, CaregiverMapping
from app.notifications.publisher import Tier2AlertEvent, publish_tier2_alert

logger = logging.getLogger(__name__)

FEATURE_GROUP_LABELS = {
    "composite": "Overall steadiness",
    "keystroke": "Typing rhythm",
    "mouse": "Mouse steadiness",
    "linguistic": "Writing clarity",
    "usage": "Daily usage pattern",
}


def _episode_dedup_key(
    *,
    result: DetectionResult,
    user_id: str,
    observed_on: date,
) -> str:
    """Stable per-episode dedup key.

    Main's detector emits an ``open_episode_id`` for sustained drift. Use that as
    the episode anchor when present so one sustained episode schedules at most one
    caregiver email; fall back to the observed date only for defensive compatibility.
    """
    episode_id = result.open_episode_id or observed_on.isoformat()
    return f"{user_id}:tier_2:{episode_id}"


def _duration_weeks(*, result: DetectionResult, observed_on: date) -> int:
    if result.open_episode is None:
        return 1
    sustained_days = max(1, (observed_on - result.open_episode.started_on).days + 1)
    return max(1, round(sustained_days / 7))


def build_tier2_alert_event(
    *,
    result: DetectionResult,
    user_id: str,
    observed_on: date,
    mapping: CaregiverMapping,
) -> Tier2AlertEvent:
    labels = [FEATURE_GROUP_LABELS[group] for group in result.drifting_feature_groups]
    return Tier2AlertEvent(
        user_id=user_id,
        caregiver_email=mapping.caregiver_email,
        dedup_key=_episode_dedup_key(result=result, user_id=user_id, observed_on=observed_on),
        display_name=mapping.display_name,
        duration_weeks=_duration_weeks(result=result, observed_on=observed_on),
        signal_labels=labels or [FEATURE_GROUP_LABELS["composite"]],
        dashboard_url=mapping.dashboard_url,
    )


def schedule_tier2_alert_if_needed(
    *,
    result: DetectionResult,
    user_id: str,
    observed_on: date,
    directory: CaregiverDirectory,
    settings: Settings,
    background_tasks: BackgroundTasks,
) -> bool:
    """Schedule a caregiver alert when a Tier 2 result has a consenting caregiver.

    Returns True when a background send was scheduled. The publisher enforces
    dedup/cooldown, so scheduling on every Tier 2 day is safe: only the first day of
    an episode results in an actual email. No-ops (and logs a coarse reason) when the
    result is not Tier 2, no caregiver mapping exists, or consent has not been given.
    """
    if result.tier != Tier.TIER_2:
        return False

    mapping = directory.get(user_id)
    if mapping is None:
        logger.info("tier2_alert_skipped_no_caregiver", extra={"user_id": user_id})
        return False
    if not mapping.consent:
        logger.info("tier2_alert_skipped_no_consent", extra={"user_id": user_id})
        return False

    event = build_tier2_alert_event(
        result=result,
        user_id=user_id,
        observed_on=observed_on,
        mapping=mapping,
    )
    background_tasks.add_task(publish_tier2_alert, event=event, settings=settings)
    logger.info(
        "tier2_alert_scheduled",
        extra={"user_id": user_id, "dedup_key": event.dedup_key},
    )
    return True
