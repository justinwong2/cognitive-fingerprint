"""Persistence for per-day detection results (the drift trajectory).

The streaming detector's output is written here one row per user-day. Storing the
trajectory lets reads (self-view, dashboard, alert) use a durable verdict instead
of replaying the whole stream on every request, and gives the dashboard a real
day-by-day series to plot.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import DailyDetectionResult
from app.detection.types import DetectionEpisode, DetectionResult, Tier


@dataclass(frozen=True)
class DetectionResultInput:
    """One computed day ready to persist."""

    user_id: str
    result_date: date
    result: DetectionResult
    detector_name: str
    config_hash: str


def store_detection_trajectory(
    session: Session,
    user_id: str,
    items: list[DetectionResultInput],
) -> None:
    """Upsert a full recomputed trajectory for one user in a single transaction.

    Keyed on ``(user_id, date)``; existing days are overwritten so a re-run with
    more history (or a new detector config) refreshes every day's verdict.
    """
    if not items:
        return

    existing = {row.date: row for row in _list_rows(session, user_id)}
    for item in items:
        row = existing.get(item.result_date)
        if row is None:
            row = DailyDetectionResult(user_id=user_id, date=item.result_date)
            session.add(row)
        _apply(row, item)
    session.commit()


def get_latest_detection_result(
    session: Session,
    user_id: str,
) -> DailyDetectionResult | None:
    return session.scalar(
        select(DailyDetectionResult)
        .where(DailyDetectionResult.user_id == user_id)
        .order_by(DailyDetectionResult.date.desc())
        .limit(1)
    )


def list_detection_results(
    session: Session,
    user_id: str,
) -> list[DailyDetectionResult]:
    """Return a user's persisted detection results in chronological order."""
    return list(_list_rows(session, user_id))


def row_to_detection_result(row: DailyDetectionResult) -> DetectionResult:
    """Rebuild the in-memory ``DetectionResult`` a stored row was derived from.

    Enough of the detector output is persisted to reproduce the fields the
    caregiver-alert and self-view disclosure paths need (tier, drift groups, and
    the open episode used for the per-episode dedup key).
    """
    episode: DetectionEpisode | None = None
    if row.open_episode_id is not None and row.episode_started_on is not None:
        episode = DetectionEpisode(
            episode_id=row.open_episode_id,
            user_id=row.user_id,
            started_on=row.episode_started_on,
            max_tier=Tier(row.episode_max_tier if row.episode_max_tier is not None else row.tier),
        )
    return DetectionResult(
        tier=Tier(row.tier),
        composite_z=row.composite_z,
        feature_group_drift_status=dict(row.feature_group_drift_status),
        drifting_feature_groups=tuple(row.drifting_feature_groups),
        per_feature_cusum_levels=dict(row.per_feature_cusum_levels),
        open_episode=episode,
        recovery_reset=row.recovery_reset,
    )


def _list_rows(session: Session, user_id: str) -> list[DailyDetectionResult]:
    return list(
        session.scalars(
            select(DailyDetectionResult)
            .where(DailyDetectionResult.user_id == user_id)
            .order_by(DailyDetectionResult.date.asc())
        )
    )


def _apply(row: DailyDetectionResult, item: DetectionResultInput) -> None:
    result = item.result
    row.tier = int(result.tier)
    row.composite_z = float(result.composite_z)
    row.drifting_feature_groups = list(result.drifting_feature_groups)
    row.feature_group_drift_status = dict(result.feature_group_drift_status)
    row.per_feature_cusum_levels = {
        key: float(value) for key, value in result.per_feature_cusum_levels.items()
    }
    row.open_episode_id = result.open_episode_id
    row.episode_started_on = (
        result.open_episode.started_on if result.open_episode is not None else None
    )
    row.episode_max_tier = (
        int(result.open_episode.max_tier) if result.open_episode is not None else None
    )
    row.recovery_reset = result.recovery_reset
    row.detector_name = item.detector_name
    row.config_hash = item.config_hash
