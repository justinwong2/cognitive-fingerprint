from __future__ import annotations

import logging
from typing import Annotated

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from app.api_errors import api_error
from app.config import Settings
from app.db.detection_results import get_latest_detection_result
from app.db.models import DailyDetectionResult
from app.db.models import DailyFeatureVector as DailyFeatureVectorRow
from app.db.repositories import list_daily_feature_vectors
from app.dependencies import get_db_session, get_settings
from app.detection.service import run_detection_stream
from app.detection.types import DetectionEpisode, DetectionResult, Tier
from app.notifications.alerting import build_tier2_alert_event
from app.notifications.caregivers import get_caregiver_directory
from app.notifications.publisher import get_alert_dedup_repository

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/v1", tags=["self-status"])
SessionDep = Annotated[Session, Depends(get_db_session)]
SettingsDep = Annotated[Settings, Depends(get_settings)]


class CaregiverDisclosure(BaseModel):
    """What the user is told about caregiver sharing, in the desktop self-view.

    ``shared`` is true only once a Tier 2 alert email for the current episode has
    actually been sent. ``display_name`` is the plain caregiver-facing name (e.g.
    "Mum"); it is never a raw account identifier and is null when nothing was shared.
    """

    shared: bool
    display_name: str | None = None

    model_config = ConfigDict(extra="forbid")


class SelfStatusResponse(BaseModel):
    """User-facing self-status: the person's own tier and any sharing disclosure.

    Deliberately carries no raw features and no cross-person score. ``tier`` is the
    personal drift tier as ``tier_0`` / ``tier_1`` / ``tier_2``.
    """

    user_id: str
    tier: str
    caregiver_disclosure: CaregiverDisclosure

    model_config = ConfigDict(extra="forbid")


def _tier_name(tier: Tier) -> str:
    return f"tier_{int(tier)}"


def _result_from_row(row: DailyDetectionResult) -> DetectionResult:
    """Rehydrate a persisted verdict into the in-memory result the disclosure reads.

    ``open_episode`` is reconstructed only to the extent the caregiver dedup key
    needs (the episode id): ``started_on`` is approximated by the row date, which
    the disclosure path does not use.
    """
    tier = Tier(row.tier)
    episode: DetectionEpisode | None = None
    if row.open_episode_id:
        episode = DetectionEpisode(
            episode_id=row.open_episode_id,
            user_id=row.user_id,
            started_on=row.date,
            max_tier=tier,
        )
    return DetectionResult(
        tier=tier,
        composite_z=row.composite_z,
        feature_group_drift_status=dict(row.feature_group_drift_status),
        drifting_feature_groups=tuple(row.drifting_feature_groups),
        per_feature_cusum_levels=dict(row.per_feature_cusum_levels),
        open_episode=episode,
        recovery_reset=row.recovery_reset,
    )


def _detect_latest(rows: list[DailyFeatureVectorRow]) -> DetectionResult:
    """Fallback recompute via the shipped v2 detector for pre-persistence history."""

    results = run_detection_stream(rows)
    assert results  # caller guarantees a non-empty history
    return results[-1][1]


def _resolve_disclosure(
    *,
    result: DetectionResult,
    user_id: str,
    observed_on: DailyDetectionResult | DailyFeatureVectorRow,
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
            observed_on=observed_on.date,
            mapping=mapping,
        )
        record = get_alert_dedup_repository(settings).get(event.dedup_key)
    except Exception:  # never surface caregiver-subsystem errors on the self-view
        logger.warning("self_status_disclosure_unavailable", extra={"user_id": user_id})
        return not_shared

    if record is None or record.status != "sent":
        return not_shared

    return CaregiverDisclosure(shared=True, display_name=mapping.display_name)


@router.get("/users/{user_id}/self-status", response_model=SelfStatusResponse)
def read_self_status(
    user_id: str,
    session: SessionDep,
    settings: SettingsDep,
) -> SelfStatusResponse:
    """Return the user's own drift tier and any caregiver-sharing disclosure.

    Reads the latest verdict persisted at ingest time (``daily_detection_results``).
    Falls back to recomputing the personal stream via the shipped v2 detector for
    any history ingested before detection persistence existed.
    """
    latest = get_latest_detection_result(session, user_id)
    if latest is not None:
        result = _result_from_row(latest)
        observed_on: DailyDetectionResult | DailyFeatureVectorRow = latest
    else:
        rows = list_daily_feature_vectors(session, user_id)
        if not rows:
            raise api_error(
                status.HTTP_404_NOT_FOUND,
                "not_found",
                "No daily feature history was found for this user.",
            )
        result = _detect_latest(rows)
        observed_on = rows[-1]

    disclosure = _resolve_disclosure(
        result=result,
        user_id=user_id,
        observed_on=observed_on,
        settings=settings,
    )
    return SelfStatusResponse(
        user_id=user_id,
        tier=_tier_name(result.tier),
        caregiver_disclosure=disclosure,
    )
