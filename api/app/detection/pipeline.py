from __future__ import annotations

from app.detection.engine import DriftDetector
from app.detection.models import (
    BaselineStats,
    DailyFeatureVector,
    DetectionResult,
    StoredDailyFeatureVector,
)
from app.detection.repository import DetectionRepository


def process_daily_features(
    payload: DailyFeatureVector,
    repository: DetectionRepository,
) -> tuple[DetectionResult, BaselineStats | None]:
    """Run personal-baseline detection for one daily vector and persist the outcome.

    Shared by real ingestion and the demo drift-injection endpoints so both drive
    detection, baseline updates, and result storage through exactly one code path.
    Alert publishing is intentionally NOT done here: it stays a route-level concern
    behind the ``publish_alert`` seam (see ``app.notifications.alerting``).
    """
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

    return result, updated_baseline
