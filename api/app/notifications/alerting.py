from __future__ import annotations

import logging
from datetime import timedelta

from fastapi import BackgroundTasks

from app.config import Settings
from app.detection.models import (
    FEATURE_GROUP_LABELS,
    BaselineStats,
    DetectionResult,
)
from app.notifications.caregivers import CaregiverDirectory, CaregiverMapping
from app.notifications.publisher import Tier2AlertEvent, publish_tier2_alert

logger = logging.getLogger(__name__)


def _sustained_days(baseline: BaselineStats | None) -> int:
    if baseline is None:
        return 0
    return int(baseline.cusum_state.get("composite", 0))


def _episode_dedup_key(result: DetectionResult, sustained_days: int) -> str:
    """Stable per-episode dedup key.

    The key is anchored to the first day of the current sustained-drift run, so it
    stays constant while a single Tier 2 episode persists (preventing a repeat email
    every day) but changes for a genuinely new episode after the drift recovers and
    the sustained counter resets.
    """
    episode_start = result.date - timedelta(days=max(sustained_days - 1, 0))
    return f"{result.user_id}:tier_2:{episode_start.isoformat()}"


def _duration_weeks(sustained_days: int) -> int:
    return max(1, round(sustained_days / 7))


def build_tier2_alert_event(
    *,
    result: DetectionResult,
    baseline: BaselineStats | None,
    mapping: CaregiverMapping,
) -> Tier2AlertEvent:
    sustained_days = _sustained_days(baseline)
    labels = [FEATURE_GROUP_LABELS[group] for group in result.drifting_feature_groups]
    return Tier2AlertEvent(
        user_id=result.user_id,
        caregiver_email=mapping.caregiver_email,
        dedup_key=_episode_dedup_key(result, sustained_days),
        display_name=mapping.display_name,
        duration_weeks=_duration_weeks(sustained_days),
        signal_labels=labels or [FEATURE_GROUP_LABELS["composite"]],
        dashboard_url=mapping.dashboard_url,
    )


def schedule_tier2_alert_if_needed(
    *,
    result: DetectionResult,
    baseline: BaselineStats | None,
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
    if result.alert_tier != "tier_2":
        return False

    mapping = directory.get(result.user_id)
    if mapping is None:
        logger.info("tier2_alert_skipped_no_caregiver", extra={"user_id": result.user_id})
        return False
    if not mapping.consent:
        logger.info("tier2_alert_skipped_no_consent", extra={"user_id": result.user_id})
        return False

    event = build_tier2_alert_event(result=result, baseline=baseline, mapping=mapping)
    background_tasks.add_task(publish_tier2_alert, event=event, settings=settings)
    logger.info(
        "tier2_alert_scheduled",
        extra={"user_id": result.user_id, "dedup_key": event.dedup_key},
    )
    return True
