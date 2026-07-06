from __future__ import annotations

import logging
from datetime import UTC, datetime

from fastapi import APIRouter, Depends

from app.config import Settings, get_settings
from app.detection.engine import DriftDetector
from app.detection.models import (
    FEATURE_GROUP_LABELS,
    DailyFeatureVector,
    DashboardSummary,
    FeatureGroup,
    FeatureGroupSummary,
    IngestDailyFeaturesResponse,
    StoredDailyFeatureVector,
    TrendPoint,
)
from app.detection.repository import DetectionRepository, get_detection_repository

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/v1", tags=["ingestion"])


def _repository(settings: Settings = Depends(get_settings)) -> DetectionRepository:
    return get_detection_repository(settings)


@router.post("/ingest/daily-features", response_model=IngestDailyFeaturesResponse)
def ingest_daily_features(
    payload: DailyFeatureVector,
    repository: DetectionRepository = Depends(_repository),
) -> IngestDailyFeaturesResponse:
    history = repository.list_feature_vectors(payload.user_id)
    baseline = repository.get_baseline(payload.user_id)
    result, updated_baseline = DriftDetector().evaluate(
        payload=payload,
        history=history,
        baseline=baseline,
    )

    repository.save_feature_vector(StoredDailyFeatureVector(**payload.model_dump()))
    if updated_baseline is not None:
        repository.save_baseline(updated_baseline)
    repository.save_detection_result(result)

    logger.info(
        "daily_features_ingested",
        extra={"tier": result.alert_tier, "user_id": payload.user_id},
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
