from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api_errors import api_error
from app.db.models import DailyFeatureVector, FeatureGroups
from app.db.repositories import list_daily_feature_vectors_for_user
from app.dependencies import get_db_session
from app.detection.config import DetectionConfig, load_detection_config
from app.detection.detector import DETECTOR_NAME, DriftDetector
from app.detection.types import DetectionResult, Tier
from app.routes.daily_features import DailyFeatureQuality, DailyFeatureVectorRequest

router = APIRouter(prefix="/v1", tags=["detection"])

DetectionStatus = Literal["collecting_baseline", "ready", "unavailable"]


class LatestDetectionStatusResponse(BaseModel):
    user_id: str
    status: DetectionStatus
    detector: str = DETECTOR_NAME
    observed_on: str | None = None
    tier: str = "tier_0"
    composite_z: float = 0.0
    composite_cusum_level: float = 0.0
    composite_cusum_threshold: float
    feature_cusum_threshold: float
    per_feature_cusum_levels: dict[str, float] = Field(default_factory=dict)
    feature_group_drift_status: dict[str, bool] = Field(default_factory=dict)
    drifting_feature_groups: list[str] = Field(default_factory=list)
    baseline_usable_days: int
    usable_days_observed: int
    missing_metrics: list[str] = Field(default_factory=list)


def _detection_config() -> DetectionConfig:
    return load_detection_config()


@router.get(
    "/users/{user_id}/detection/latest",
    response_model=LatestDetectionStatusResponse,
)
def read_latest_detection_status(
    user_id: str,
    session: Session = Depends(get_db_session),
    detection_config: DetectionConfig = Depends(_detection_config),
) -> LatestDetectionStatusResponse:
    rows = list_daily_feature_vectors_for_user(session, user_id)
    if not rows:
        raise api_error(
            status.HTTP_404_NOT_FOUND,
            "not_found",
            "No daily feature vector was found for this user.",
        )

    missing_metrics = sorted(_missing_configured_metrics(rows, detection_config))
    if missing_metrics:
        latest = rows[-1]
        return _base_response(
            user_id=user_id,
            detection_config=detection_config,
            status="unavailable",
            observed_on=latest.date.isoformat(),
            usable_days_observed=sum(1 for row in rows if row.usable_day),
            missing_metrics=missing_metrics,
        )

    detector = DriftDetector(detection_config)
    detector.start_user()
    latest_result: DetectionResult | None = None
    latest_observed_on: str | None = None

    for row in rows:
        latest_result = detector.observe_day(_row_to_request(row))
        latest_observed_on = row.date.isoformat()

    usable_days_observed = sum(1 for row in rows if row.usable_day)
    if latest_result is None:
        return _base_response(
            user_id=user_id,
            detection_config=detection_config,
            status="collecting_baseline",
            usable_days_observed=usable_days_observed,
        )

    return LatestDetectionStatusResponse(
        user_id=user_id,
        status=(
            "ready"
            if usable_days_observed >= detection_config.baseline.baseline_usable_days
            else "collecting_baseline"
        ),
        observed_on=latest_observed_on,
        tier=_tier_name(latest_result.tier),
        composite_z=latest_result.composite_z,
        composite_cusum_level=latest_result.composite_cusum_level,
        composite_cusum_threshold=detection_config.cusum.h_composite,
        feature_cusum_threshold=detection_config.cusum.h_feature,
        per_feature_cusum_levels=dict(latest_result.per_feature_cusum_levels),
        feature_group_drift_status=dict(latest_result.feature_group_drift_status),
        drifting_feature_groups=list(latest_result.drifting_feature_groups),
        baseline_usable_days=detection_config.baseline.baseline_usable_days,
        usable_days_observed=usable_days_observed,
    )


def _base_response(
    *,
    user_id: str,
    detection_config: DetectionConfig,
    status: DetectionStatus,
    observed_on: str | None = None,
    usable_days_observed: int = 0,
    missing_metrics: list[str] | None = None,
) -> LatestDetectionStatusResponse:
    return LatestDetectionStatusResponse(
        user_id=user_id,
        status=status,
        observed_on=observed_on,
        composite_cusum_threshold=detection_config.cusum.h_composite,
        feature_cusum_threshold=detection_config.cusum.h_feature,
        baseline_usable_days=detection_config.baseline.baseline_usable_days,
        usable_days_observed=usable_days_observed,
        missing_metrics=missing_metrics or [],
    )


def _missing_configured_metrics(
    rows: list[DailyFeatureVector],
    detection_config: DetectionConfig,
) -> set[str]:
    missing: set[str] = set()
    for row in rows:
        missing.update(_missing_metrics_for_feature_groups(row.feature_groups, detection_config))
    return missing


def _missing_metrics_for_feature_groups(
    feature_groups: FeatureGroups,
    detection_config: DetectionConfig,
) -> set[str]:
    missing: set[str] = set()
    for metric in detection_config.metrics:
        group_metrics = feature_groups.get(metric.group)
        if group_metrics is None or metric.metric not in group_metrics:
            missing.add(metric.key)
    return missing


def _row_to_request(row: DailyFeatureVector) -> DailyFeatureVectorRequest:
    return DailyFeatureVectorRequest(
        user_id=row.user_id,
        device_id=row.device_id,
        date=row.date,
        schema_version=row.schema_version,
        feature_groups=row.feature_groups,
        quality=DailyFeatureQuality(
            usable_day=row.usable_day,
            session_count=row.session_count,
            source=row.source,
        ),
    )


def _tier_name(tier: Tier) -> str:
    return f"tier_{int(tier)}"
