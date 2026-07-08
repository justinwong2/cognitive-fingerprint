from __future__ import annotations

import logging
from typing import Annotated

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from app.api_errors import api_error
from app.config import Settings
from app.db.detection_results import get_latest_detection_result, row_to_detection_result
from app.db.models import DailyDetectionResult
from app.dependencies import get_db_session, get_settings
from app.detection.types import DetectionResult, Tier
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
    personal drift tier as ``tier_0`` / ``tier_1`` / ``tier_2``. ``alert_available``
    is true when a Tier 2 change is present with a consenting caregiver and no email
    has yet been sent for the episode — the desktop dashboard shows the "notify my
    caregiver" action only then (sending is always user-initiated, never automatic).
    """

    user_id: str
    tier: str
    caregiver_disclosure: CaregiverDisclosure
    alert_available: bool = False

    model_config = ConfigDict(extra="forbid")


def _tier_name(tier: Tier) -> str:
    return f"tier_{int(tier)}"


def _resolve_disclosure(
    *,
    result: DetectionResult,
    user_id: str,
    observed_on: DailyDetectionResult,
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


def _alert_available(
    *,
    result: DetectionResult,
    user_id: str,
    observed_on: DailyDetectionResult,
    settings: Settings,
) -> bool:
    """Whether the user may trigger a Tier 2 caregiver email right now.

    True only for a Tier 2 result with a consenting caregiver where no email for
    the current episode has already been sent or queued (a prior failure may be
    retried). Mirrors the send endpoint's own guards so the dashboard button and
    the action agree. Degrades to False on any caregiver-subsystem error.
    """
    if result.tier != Tier.TIER_2:
        return False
    try:
        mapping = get_caregiver_directory(settings).get(user_id)
        if mapping is None or not mapping.consent:
            return False
        event = build_tier2_alert_event(
            result=result,
            user_id=user_id,
            observed_on=observed_on.date,
            mapping=mapping,
        )
        record = get_alert_dedup_repository(settings).get(event.dedup_key)
    except Exception:
        logger.warning("self_status_alert_availability_unavailable", extra={"user_id": user_id})
        return False

    return record is None or record.status == "failed"


@router.get("/users/{user_id}/self-status", response_model=SelfStatusResponse)
def read_self_status(
    user_id: str,
    session: SessionDep,
    settings: SettingsDep,
) -> SelfStatusResponse:
    """Return the user's own drift tier and any caregiver-sharing disclosure.

    Reads the latest persisted detection result (written on ingest by the
    trajectory recompute), so the desktop self-view and the Tier 2 desktop
    notification share one durable source of truth without replaying the stream.
    """
    latest = get_latest_detection_result(session, user_id)
    if latest is None:
        raise api_error(
            status.HTTP_404_NOT_FOUND,
            "not_found",
            "No detection history was found for this user.",
        )

    result = row_to_detection_result(latest)
    disclosure = _resolve_disclosure(
        result=result,
        user_id=user_id,
        observed_on=latest,
        settings=settings,
    )
    return SelfStatusResponse(
        user_id=user_id,
        tier=_tier_name(result.tier),
        caregiver_disclosure=disclosure,
        alert_available=_alert_available(
            result=result,
            user_id=user_id,
            observed_on=latest,
            settings=settings,
        ),
    )
