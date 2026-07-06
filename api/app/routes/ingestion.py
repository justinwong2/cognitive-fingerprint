from __future__ import annotations

import logging
from datetime import UTC, datetime

from fastapi import APIRouter, BackgroundTasks, Depends

from app.config import Settings, get_settings
from app.detection.models import (
    FEATURE_GROUP_LABELS,
    DailyFeatureVector,
    DashboardSummary,
    FeatureGroup,
    FeatureGroupSummary,
    IngestDailyFeaturesResponse,
    TrendPoint,
)
from app.detection.pipeline import process_daily_features
from app.detection.repository import DetectionRepository, get_detection_repository
from app.notifications.alerting import schedule_tier2_alert_if_needed
from app.notifications.caregivers import CaregiverDirectory, get_caregiver_directory

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/v1", tags=["ingestion"])


def _repository(settings: Settings = Depends(get_settings)) -> DetectionRepository:
    return get_detection_repository(settings)


def _caregiver_directory(settings: Settings = Depends(get_settings)) -> CaregiverDirectory:
    return get_caregiver_directory(settings)


@router.post("/ingest/daily-features", response_model=IngestDailyFeaturesResponse)
def ingest_daily_features(
    payload: DailyFeatureVector,
    background_tasks: BackgroundTasks,
    repository: DetectionRepository = Depends(_repository),
    directory: CaregiverDirectory = Depends(_caregiver_directory),
    settings: Settings = Depends(get_settings),
) -> IngestDailyFeaturesResponse:
    result, updated_baseline = process_daily_features(payload, repository)

    scheduled = schedule_tier2_alert_if_needed(
        result=result,
        baseline=updated_baseline,
        directory=directory,
        settings=settings,
        background_tasks=background_tasks,
    )

    logger.info(
        "daily_features_ingested",
        extra={
            "tier": result.alert_tier,
            "user_id": payload.user_id,
            "alert_scheduled": scheduled,
        },
    )
    return IngestDailyFeaturesResponse(accepted=True, detection=result)


@router.get("/users/{user_id}/dashboard", response_model=DashboardSummary)
def get_dashboard_summary(
    user_id: str,
    repository: DetectionRepository = Depends(_repository),
) -> DashboardSummary:
    results = repository.list_detection_results(user_id)
    latest = results[-1] if results else None
    trend_points = [
        TrendPoint(
            date=result.date,
            tier=result.alert_tier,
            composite_deviation=result.composite_deviation,
        )
        for result in results[-30:]
    ]
    groups = _feature_group_summaries(latest.drifting_feature_groups if latest else [])
    return DashboardSummary(
        user_id=user_id,
        current_tier=latest.alert_tier if latest else "tier_0",
        trend_points=trend_points,
        feature_group_summaries=groups,
        last_updated=datetime.now(tz=UTC),
    )


def _feature_group_summaries(drifting_groups: list[FeatureGroup]) -> list[FeatureGroupSummary]:
    summaries: list[FeatureGroupSummary] = []
    groups: tuple[FeatureGroup, ...] = ("keystroke", "linguistic", "mouse", "usage")
    for group in groups:
        shifted = group in drifting_groups
        summaries.append(
            FeatureGroupSummary(
                group=group,
                label=FEATURE_GROUP_LABELS[group],
                direction="shifted" if shifted else "steady",
                confidence="medium" if shifted else "low",
            )
        )
    return summaries
