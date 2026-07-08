"""Recompute and persist a user's day-by-day drift trajectory.

The shipped detector (``drift-detector-v2``) is a streaming, no-look-ahead
machine: it must see a user's days in date order, carrying frozen-baseline,
whitening, CUSUM, and tier state across days. There is no serialized detector
state, so "run the detector for today" is implemented as a deterministic replay
of the user's full stored vector history through a fresh detector, persisting one
result per day. Replay is idempotent and cheap at hackathon history lengths, and
avoids the fragility of migrating serialized detector internals across config or
detector-version changes.
"""

from __future__ import annotations

from datetime import date

from sqlalchemy.orm import Session

from app.db.detection_results import DetectionResultInput, store_detection_trajectory
from app.db.models import DailyFeatureVector
from app.db.repositories import list_daily_feature_vectors
from app.detection.config import DetectionConfig, load_detection_config
from app.detection.detector_v2 import DETECTOR_NAME, DriftDetectorV2
from app.detection.types import DetectionResult
from app.routes.daily_features import DailyFeatureVectorRequest, serialize_daily_feature

TrajectoryPoint = tuple[date, DetectionResult]


def compute_trajectory(
    rows: list[DailyFeatureVector],
    config: DetectionConfig,
) -> list[TrajectoryPoint]:
    """Replay stored daily vectors through a fresh detector, in date order."""
    detector = DriftDetectorV2(config)
    detector.start_user()
    return [(row.date, detector.observe_day(_row_to_request(row))) for row in rows]


def recompute_and_store_trajectory(
    session: Session,
    user_id: str,
    config: DetectionConfig | None = None,
) -> list[TrajectoryPoint]:
    """Recompute a user's trajectory from stored vectors and persist every day.

    Called on ingest so each newly arrived day advances the persisted trajectory.
    Returns the computed points (empty when the user has no stored vectors).
    """
    resolved = config if config is not None else load_detection_config()
    rows = list_daily_feature_vectors(session, user_id)
    trajectory = compute_trajectory(rows, resolved)
    if trajectory:
        config_hash = resolved.config_hash()
        store_detection_trajectory(
            session,
            user_id,
            [
                DetectionResultInput(
                    user_id=user_id,
                    result_date=observed_on,
                    result=result,
                    detector_name=DETECTOR_NAME,
                    config_hash=config_hash,
                )
                for observed_on, result in trajectory
            ],
        )
    return trajectory


def _row_to_request(row: DailyFeatureVector) -> DailyFeatureVectorRequest:
    return DailyFeatureVectorRequest.model_validate(serialize_daily_feature(row))
