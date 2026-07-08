"""Detection trajectory readback and the user-initiated Tier 2 caregiver alert.

The trajectory is the day-by-day series of persisted detector verdicts written on
ingest. The alert send here is deliberately *user-initiated*: a Tier 2 change is
surfaced to the monitored person, who chooses whether to notify their caregiver.
Nothing on the automatic ingest path sends email.
"""

from __future__ import annotations

import logging
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from app.api_errors import api_error
from app.config import Settings
from app.db.detection_results import (
    get_latest_detection_result,
    list_detection_results,
    row_to_detection_result,
)
from app.db.models import DailyDetectionResult
from app.dependencies import get_db_session, get_settings
from app.detection.types import Tier
from app.notifications.alerting import build_tier2_alert_event
from app.notifications.caregivers import get_caregiver_directory
from app.notifications.publisher import publish_tier2_alert

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/v1", tags=["detection"])
SessionDep = Annotated[Session, Depends(get_db_session)]
SettingsDep = Annotated[Settings, Depends(get_settings)]


def _tier_name(tier: int) -> str:
    return f"tier_{int(tier)}"


class TrajectoryPoint(BaseModel):
    """One day on the drift trajectory.

    Carries only detector outputs — the personal tier, the standardized overall
    evidence, and the plain group names that were drifting — never raw features.
    """

    date: str
    tier: str
    composite_z: float
    drifting_feature_groups: list[str]

    model_config = ConfigDict(extra="forbid")


class DetectionTrajectoryResponse(BaseModel):
    user_id: str
    detector: str
    points: list[TrajectoryPoint]

    model_config = ConfigDict(extra="forbid")


class SendTier2AlertResponse(BaseModel):
    """Outcome of a dashboard-initiated Tier 2 caregiver notification."""

    status: Literal["sent", "duplicate", "failed", "unavailable"]
    detail: str

    model_config = ConfigDict(extra="forbid")


def _to_point(row: DailyDetectionResult) -> TrajectoryPoint:
    return TrajectoryPoint(
        date=row.date.isoformat(),
        tier=_tier_name(row.tier),
        composite_z=row.composite_z,
        drifting_feature_groups=list(row.drifting_feature_groups),
    )


@router.get("/users/{user_id}/detection/trajectory", response_model=DetectionTrajectoryResponse)
def read_detection_trajectory(user_id: str, session: SessionDep) -> DetectionTrajectoryResponse:
    """Return the user's persisted day-by-day drift trajectory in date order."""
    rows = list_detection_results(session, user_id)
    if not rows:
        raise api_error(
            status.HTTP_404_NOT_FOUND,
            "not_found",
            "No detection history was found for this user.",
        )
    detector = rows[-1].detector_name
    return DetectionTrajectoryResponse(
        user_id=user_id,
        detector=detector,
        points=[_to_point(row) for row in rows],
    )


@router.post("/users/{user_id}/tier2-alert/send", response_model=SendTier2AlertResponse)
def send_tier2_alert(
    user_id: str,
    session: SessionDep,
    settings: SettingsDep,
) -> SendTier2AlertResponse:
    """Send the Tier 2 caregiver email for the user's current sustained change.

    User-initiated from the dashboard. Sends only when the latest persisted result
    is Tier 2 and a consenting caregiver is registered; the publisher's per-episode
    dedup means pressing the button twice for one episode results in one email.
    """
    latest = get_latest_detection_result(session, user_id)
    if latest is None:
        raise api_error(
            status.HTTP_404_NOT_FOUND,
            "not_found",
            "No detection history was found for this user.",
        )

    result = row_to_detection_result(latest)
    if result.tier != Tier.TIER_2:
        return SendTier2AlertResponse(
            status="unavailable",
            detail="There is no sustained change to share right now.",
        )

    mapping = get_caregiver_directory(settings).get(user_id)
    if mapping is None or not mapping.consent:
        return SendTier2AlertResponse(
            status="unavailable",
            detail="Caregiver sharing is not set up for this account.",
        )

    event = build_tier2_alert_event(
        result=result,
        user_id=user_id,
        observed_on=latest.date,
        mapping=mapping,
    )
    outcome = publish_tier2_alert(event=event, settings=settings)
    logger.info(
        "tier2_alert_user_initiated",
        extra={"user_id": user_id, "status": outcome.status},
    )

    if outcome.status == "sent":
        return SendTier2AlertResponse(status="sent", detail="Your caregiver has been notified.")
    if outcome.status == "duplicate":
        return SendTier2AlertResponse(
            status="duplicate",
            detail="Your caregiver was already notified about this change.",
        )
    return SendTier2AlertResponse(
        status="failed",
        detail="The notification could not be sent. Please try again later.",
    )
