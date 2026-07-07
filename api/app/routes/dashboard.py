from __future__ import annotations

import logging
from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api_errors import api_error
from app.config import Settings
from app.dashboard.model import DashboardModel, build_dashboard_model, requests_from_rows
from app.db.repositories import list_daily_feature_vectors
from app.dependencies import get_db_session, get_settings
from app.detection.config import load_detection_config
from app.notifications.disclosure import resolve_disclosure

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/v1", tags=["dashboard"])
SessionDep = Annotated[Session, Depends(get_db_session)]
SettingsDep = Annotated[Settings, Depends(get_settings)]


@router.get("/users/{user_id}/dashboard", response_model=DashboardModel)
def read_dashboard(
    user_id: str,
    session: SessionDep,
    settings: SettingsDep,
) -> DashboardModel:
    """Return the shared dashboard model computed from the user's stored history.

    Replays drift-detector-v2 over the stored daily vectors on demand (no
    detection-results persistence), exactly like self-status and the caregiver
    page, so every read view surfaces the same tiers and drifting groups.
    """
    rows = list_daily_feature_vectors(session, user_id)
    if not rows:
        raise api_error(
            status.HTTP_404_NOT_FOUND,
            "not_found",
            "No daily feature history was found for this user.",
        )

    computation = build_dashboard_model(requests_from_rows(rows), load_detection_config())
    model = computation.model
    if not model.calibrating:
        model.caregiver_disclosure = resolve_disclosure(
            result=computation.latest_result,
            user_id=user_id,
            observed_on=rows[-1].date,
            settings=settings,
        )

    logger.info("dashboard_served", extra={"user_id": user_id, "tier": model.tier})
    return model
