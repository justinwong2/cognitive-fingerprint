"""Per-day scoring against a frozen personal baseline."""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import cast

import numpy as np
from numpy.typing import NDArray

from app.detection.baseline import BaselineStats
from app.detection.config import Direction, MetricDirectionConfig

FloatArray = NDArray[np.float64]


@dataclass(frozen=True)
class ScoreResult:
    """All slice-2 scores for one post-baseline day."""

    raw_z_scores: dict[str, float]
    corrected_z_scores: dict[str, float]
    raw_z_vector: FloatArray
    corrected_z_vector: FloatArray
    mahalanobis_d: float
    composite_z: float


def direction_by_metric(metrics: Sequence[MetricDirectionConfig]) -> dict[str, Direction]:
    """Return direction-table rows keyed by fully-qualified metric name."""

    return {metric.key: metric.direction for metric in metrics}


def score_day(
    *,
    metric_keys: Sequence[str],
    values: Sequence[float],
    baseline: BaselineStats,
    directions_by_metric: Mapping[str, Direction],
) -> ScoreResult:
    """Score one day; corrected z-scores are positive in the concerning direction."""

    keys = tuple(metric_keys)
    if keys != baseline.metric_keys:
        raise ValueError("Daily feature vector metric order does not match the frozen baseline.")

    missing_direction_keys = [key for key in keys if key not in directions_by_metric]
    if missing_direction_keys:
        raise ValueError(
            "Detection direction table is missing metrics: "
            + ", ".join(sorted(missing_direction_keys))
        )

    row = _coerce_row(values, expected_width=len(keys))
    raw_z_vector = (row - baseline.means) / baseline.sds
    corrected_z_vector = cast(
        FloatArray,
        np.asarray(
            [
                _correct_z(raw_z_vector[index], directions_by_metric[key])
                for index, key in enumerate(keys)
            ],
            dtype=np.float64,
        ),
    )
    mahalanobis_d = _mahalanobis_distance(row, baseline)
    composite_z = (
        mahalanobis_d - baseline.composite_reference_mean
    ) / baseline.composite_reference_sd

    return ScoreResult(
        raw_z_scores={key: float(raw_z_vector[index]) for index, key in enumerate(keys)},
        corrected_z_scores={
            key: float(corrected_z_vector[index]) for index, key in enumerate(keys)
        },
        raw_z_vector=raw_z_vector,
        corrected_z_vector=corrected_z_vector,
        mahalanobis_d=mahalanobis_d,
        composite_z=float(composite_z),
    )


def _correct_z(value: float, direction: Direction) -> float:
    if direction == Direction.HIGHER_WORSE:
        return float(value)
    if direction == Direction.LOWER_WORSE:
        return float(-value)
    return float(value)


def _coerce_row(values: Sequence[float], *, expected_width: int) -> FloatArray:
    row = cast(FloatArray, np.asarray(values, dtype=np.float64))
    if row.ndim != 1:
        raise ValueError("Daily feature vector row must be one-dimensional.")
    if row.shape[0] != expected_width:
        raise ValueError("Daily feature vector row width does not match metric_keys.")
    if not np.all(np.isfinite(row)):
        raise ValueError("Daily feature vector row must contain only finite numeric values.")
    return row


def _mahalanobis_distance(row: FloatArray, baseline: BaselineStats) -> float:
    diff = row - baseline.means
    squared = float(diff.T @ baseline.inverse_covariance @ diff)
    return math.sqrt(max(squared, 0.0))
