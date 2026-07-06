"""Minimal real detector tracer bullet for Milestone 3 slice 1."""

from __future__ import annotations

import numpy as np

from app.db.models import FeatureGroups
from app.detection.config import DetectionConfig
from app.detection.types import DetectionResult, Tier
from app.routes.daily_features import DailyFeatureVectorRequest

DETECTOR_NAME = "drift-detector-v1"


def _flatten_feature_groups(feature_groups: FeatureGroups) -> tuple[list[str], list[float]]:
    keys: list[str] = []
    values: list[float] = []
    for group in sorted(feature_groups):
        metrics = feature_groups[group]
        for metric in sorted(metrics):
            keys.append(f"{group}.{metric}")
            values.append(float(metrics[metric]))
    return keys, values


class DriftDetector:
    """Thin configured detector behind the production ``Detector`` protocol."""

    name = DETECTOR_NAME

    def __init__(self, config: DetectionConfig) -> None:
        self._config = config
        self.start_user()

    def start_user(self) -> None:
        self._metric_keys: list[str] | None = None
        self._baseline_rows: list[list[float]] = []
        self._means: np.ndarray | None = None
        self._sds: np.ndarray | None = None
        self._tier1_run = 0

    def observe_day(self, day: DailyFeatureVectorRequest) -> DetectionResult:
        if not day.quality.usable_day:
            return DetectionResult(tier=Tier.TIER_0, composite_z=0.0)

        keys, row = _flatten_feature_groups(day.feature_groups)
        if self._metric_keys is None:
            self._metric_keys = keys
        elif keys != self._metric_keys:
            raise ValueError("Daily feature vector metric set changed within a detector stream.")

        if self._means is None:
            self._baseline_rows.append(row)
            if len(self._baseline_rows) >= self._config.baseline.baseline_usable_days:
                self._freeze_baseline()
            return DetectionResult(tier=Tier.TIER_0, composite_z=0.0)

        composite = self._composite_score(row)
        self._tier1_run = self._tier1_run + 1 if composite > self._config.cusum.h_composite else 0
        tier = (
            Tier.TIER_1 if self._tier1_run >= self._config.tiers.tier1_sustain_days else Tier.TIER_0
        )
        return DetectionResult(tier=tier, composite_z=composite)

    def _freeze_baseline(self) -> None:
        matrix = np.asarray(self._baseline_rows, dtype=float)
        self._means = matrix.mean(axis=0)
        sds = matrix.std(axis=0, ddof=0)
        self._sds = np.where(
            sds < self._config.baseline.sd_floor, self._config.baseline.sd_floor, sds
        )

    def _composite_score(self, row: list[float]) -> float:
        assert self._means is not None and self._sds is not None
        z = (np.asarray(row, dtype=float) - self._means) / self._sds
        return float(np.mean(np.abs(z)))
