"""Persistence for per-day drift-detection verdicts.

Detection is stateless at rest: each ingest replays the user's stored history
and upserts one row per day (idempotent on ``user_id, date``), so re-ingesting
or backfilling a day simply refreshes the affected verdicts.
"""

from __future__ import annotations

from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import DailyDetectionResult
from app.detection.types import DetectionResult


def _apply_result(
    row: DailyDetectionResult,
    result: DetectionResult,
    *,
    detector_name: str,
    config_hash: str,
) -> None:
    row.detector_name = detector_name
    row.config_hash = config_hash
    row.tier = int(result.tier)
    row.composite_z = float(result.composite_z)
    row.drifting_feature_groups = list(result.drifting_feature_groups)
    row.feature_group_drift_status = dict(result.feature_group_drift_status)
    row.per_feature_cusum_levels = dict(result.per_feature_cusum_levels)
    row.open_episode_id = result.open_episode_id
    row.recovery_reset = result.recovery_reset


def upsert_detection_results(
    session: Session,
    *,
    user_id: str,
    detector_name: str,
    config_hash: str,
    results: list[tuple[date, DetectionResult]],
) -> None:
    """Idempotently upsert one detection row per (user_id, date)."""

    if not results:
        return

    existing = {
        row.date: row
        for row in session.scalars(
            select(DailyDetectionResult).where(DailyDetectionResult.user_id == user_id)
        )
    }
    for result_date, result in results:
        row = existing.get(result_date)
        if row is None:
            row = DailyDetectionResult(user_id=user_id, date=result_date)
            session.add(row)
            existing[result_date] = row
        _apply_result(row, result, detector_name=detector_name, config_hash=config_hash)

    session.commit()


def get_latest_detection_result(
    session: Session,
    user_id: str,
) -> DailyDetectionResult | None:
    """Return the most recent persisted verdict for a user, if any."""

    return session.scalar(
        select(DailyDetectionResult)
        .where(DailyDetectionResult.user_id == user_id)
        .order_by(DailyDetectionResult.date.desc(), DailyDetectionResult.computed_at.desc())
        .limit(1)
    )


def list_detection_results(
    session: Session,
    user_id: str,
) -> list[DailyDetectionResult]:
    """Return a user's persisted verdicts in chronological order (dashboard timeline)."""

    return list(
        session.scalars(
            select(DailyDetectionResult)
            .where(DailyDetectionResult.user_id == user_id)
            .order_by(DailyDetectionResult.date.asc())
        )
    )
