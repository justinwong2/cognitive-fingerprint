from __future__ import annotations

import logging
from typing import Annotated

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from app.api_errors import api_error
from app.config import Settings
from app.dashboard.model import build_dashboard_model, requests_from_rows
from app.db.detection_results import get_latest_detection_result
from app.db.models import DailyDetectionResult
from app.db.repositories import list_daily_feature_vectors
from app.dependencies import get_db_session, get_settings
from app.detection.config import load_detection_config
from app.detection.types import DetectionEpisode, DetectionResult, Tier
from app.notifications.disclosure import CaregiverDisclosure, resolve_disclosure

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/v1", tags=["self-status"])
SessionDep = Annotated[Session, Depends(get_db_session)]
SettingsDep = Annotated[Settings, Depends(get_settings)]

__all__ = ["CaregiverDisclosure", "SelfStatusResponse", "router"]


class SelfStatusResponse(BaseModel):
    """User-facing self-status: the person's own tier and any sharing disclosure.

    Deliberately carries no raw features and no cross-person score. ``tier`` is the
    personal drift tier as ``tier_0`` / ``tier_1`` / ``tier_2``.
    """

    user_id: str
    tier: str
    caregiver_disclosure: CaregiverDisclosure

    model_config = ConfigDict(extra="forbid")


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


@router.get("/users/{user_id}/self-status", response_model=SelfStatusResponse)
def read_self_status(
    user_id: str,
    session: SessionDep,
    settings: SettingsDep,
) -> SelfStatusResponse:
    """Return the user's own drift tier and any caregiver-sharing disclosure.

    Reads the latest verdict persisted at ingest time (``daily_detection_results``).
    For any history ingested before detection persistence existed, falls back to
    replaying drift-detector-v2 through the shared dashboard helper over stored
    daily vectors, so the desktop self-view, the dashboard, and the caregiver page
    agree on the same result. A calibrating history reads as ``tier_0``: no drift
    is surfaced before the baseline is learned.
    """
    latest = get_latest_detection_result(session, user_id)
    if latest is not None:
        result = _result_from_row(latest)
        observed_on = latest.date
    else:
        rows = list_daily_feature_vectors(session, user_id)
        if not rows:
            raise api_error(
                status.HTTP_404_NOT_FOUND,
                "not_found",
                "No daily feature history was found for this user.",
            )
        computation = build_dashboard_model(requests_from_rows(rows), load_detection_config())
        result = computation.latest_result
        observed_on = rows[-1].date

    disclosure = resolve_disclosure(
        result=result,
        user_id=user_id,
        observed_on=observed_on,
        settings=settings,
    )
    return SelfStatusResponse(
        user_id=user_id,
        tier=f"tier_{int(result.tier)}",
        caregiver_disclosure=disclosure,
    )
