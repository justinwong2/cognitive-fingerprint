"""Frozen personal baseline statistics for the drift detector."""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass
from typing import cast

import numpy as np
from numpy.typing import NDArray

from app.detection.config import BaselineConfig

FloatArray = NDArray[np.float64]
MIN_COVARIANCE_SHRINKAGE = 0.1
MAX_COVARIANCE_CONDITION_NUMBER = 1e12


class BaselineNotReadyError(RuntimeError):
    """Raised when a caller asks for baseline stats before the freeze point."""


@dataclass(frozen=True)
class BaselineStats:
    """Frozen baseline statistics for one user's metric stream."""

    metric_keys: tuple[str, ...]
    means: FloatArray
    sds: FloatArray
    covariance: FloatArray
    inverse_covariance: FloatArray
    composite_reference_mean: float
    composite_reference_sd: float


class BaselineAccumulator:
    """Collect usable baseline rows, then freeze exactly once."""

    def __init__(self, config: BaselineConfig) -> None:
        self._config = config
        self._metric_keys: tuple[str, ...] | None = None
        self._rows: list[list[float]] = []
        self._stats: BaselineStats | None = None

    def observe(
        self,
        metric_keys: Sequence[str],
        values: Sequence[float],
    ) -> BaselineStats | None:
        """Add one usable day and return stats only when the baseline freezes."""

        if self._stats is not None:
            return self._stats

        keys = tuple(metric_keys)
        row = _coerce_row(values, expected_width=len(keys))
        if self._metric_keys is None:
            self._metric_keys = keys
        elif keys != self._metric_keys:
            raise ValueError("Daily feature vector metric set changed within a detector stream.")

        self._rows.append(row)
        if len(self._rows) < self._config.baseline_usable_days:
            return None

        self._stats = freeze_baseline(keys, rows=self._rows, config=self._config)
        return self._stats

    @property
    def stats(self) -> BaselineStats:
        if self._stats is None:
            raise BaselineNotReadyError("Baseline has not frozen yet.")
        return self._stats


def freeze_baseline(
    metric_keys: Sequence[str],
    *,
    rows: Sequence[Sequence[float]],
    config: BaselineConfig,
) -> BaselineStats:
    """Freeze means, SDs, shrunk covariance, inverse, and composite reference."""

    keys = tuple(metric_keys)
    matrix = _coerce_matrix(rows, expected_width=len(keys))
    if matrix.shape[0] < config.baseline_usable_days:
        raise ValueError(
            "Cannot freeze baseline before baseline_usable_days usable rows are collected."
        )
    if config.covariance_shrinkage < MIN_COVARIANCE_SHRINKAGE:
        raise ValueError(
            "covariance_shrinkage must be at least "
            f"{MIN_COVARIANCE_SHRINKAGE:.1f} for a stable inverse."
        )

    means = matrix.mean(axis=0)
    centered = matrix - means
    observed_covariance = (centered.T @ centered) / float(matrix.shape[0])
    floored_variances = np.maximum(np.diag(observed_covariance), config.sd_floor**2)
    covariance_with_floor = np.array(observed_covariance, dtype=np.float64, copy=True)
    np.fill_diagonal(covariance_with_floor, floored_variances)

    diagonal_covariance = cast(FloatArray, np.diag(floored_variances))
    alpha = config.covariance_shrinkage
    covariance = ((1.0 - alpha) * covariance_with_floor) + (alpha * diagonal_covariance)
    condition_number = float(np.linalg.cond(covariance))
    if not math.isfinite(condition_number) or condition_number > MAX_COVARIANCE_CONDITION_NUMBER:
        raise ValueError(
            "Shrunk covariance condition number is too high for a stable inverse: "
            f"{condition_number:.3g}"
        )

    inverse_covariance = cast(FloatArray, np.linalg.inv(covariance))
    sds = cast(FloatArray, np.sqrt(floored_variances))
    baseline_distances = _mahalanobis_distances(matrix, means, inverse_covariance)
    reference_mean = float(np.mean(baseline_distances))
    reference_sd = max(float(np.std(baseline_distances, ddof=0)), config.sd_floor)

    return BaselineStats(
        metric_keys=keys,
        means=means,
        sds=sds,
        covariance=covariance,
        inverse_covariance=inverse_covariance,
        composite_reference_mean=reference_mean,
        composite_reference_sd=reference_sd,
    )


def _coerce_matrix(rows: Sequence[Sequence[float]], *, expected_width: int) -> FloatArray:
    matrix = cast(FloatArray, np.asarray(rows, dtype=np.float64))
    if matrix.ndim != 2:
        raise ValueError("Baseline rows must be a two-dimensional matrix.")
    if matrix.shape[1] != expected_width:
        raise ValueError("Baseline row width does not match metric_keys.")
    if not np.all(np.isfinite(matrix)):
        raise ValueError("Baseline rows must contain only finite numeric values.")
    return matrix


def _coerce_row(values: Sequence[float], *, expected_width: int) -> list[float]:
    row = [float(value) for value in values]
    if len(row) != expected_width:
        raise ValueError("Daily feature vector row width does not match metric_keys.")
    if not all(math.isfinite(value) for value in row):
        raise ValueError("Daily feature vector row must contain only finite numeric values.")
    return row


def _mahalanobis_distances(
    matrix: FloatArray,
    means: FloatArray,
    inverse_covariance: FloatArray,
) -> FloatArray:
    centered = matrix - means
    squared = np.einsum("ij,jk,ik->i", centered, inverse_covariance, centered)
    return cast(FloatArray, np.sqrt(np.maximum(squared, 0.0)))
