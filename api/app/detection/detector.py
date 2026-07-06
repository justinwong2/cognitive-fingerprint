"""Streaming drift detector assembly for the Milestone 3 detection engine."""

from __future__ import annotations

from app.db.models import FeatureGroups
from app.detection.baseline import BaselineAccumulator, BaselineStats
from app.detection.config import DetectionConfig
from app.detection.scoring import direction_by_metric, score_day
from app.detection.types import DetectionResult, Tier
from app.routes.daily_features import DailyFeatureVectorRequest

DETECTOR_NAME = "drift-detector-v1"


def _configured_metric_keys(config: DetectionConfig) -> tuple[str, ...]:
    return tuple(metric.key for metric in config.metrics)


def _flatten_configured_feature_groups(
    feature_groups: FeatureGroups,
    metric_keys: tuple[str, ...],
) -> tuple[list[str], list[float]]:
    values_by_key: dict[str, float] = {}
    for key in metric_keys:
        group, metric = key.split(".", maxsplit=1)
        try:
            values_by_key[key] = float(feature_groups[group][metric])
        except KeyError as exc:
            raise ValueError(f"Daily feature vector is missing configured metric {key!r}.") from exc

    return list(metric_keys), [values_by_key[key] for key in metric_keys]


class DriftDetector:
    """Thin configured detector behind the production ``Detector`` protocol."""

    name = DETECTOR_NAME

    def __init__(self, config: DetectionConfig) -> None:
        self._config = config
        self._metric_keys = _configured_metric_keys(config)
        self._directions_by_metric = direction_by_metric(config.metrics)
        self.start_user()

    def start_user(self) -> None:
        self._baseline = BaselineAccumulator(self._config.baseline)
        self._baseline_stats: BaselineStats | None = None
        self._tier1_run = 0

    def observe_day(self, day: DailyFeatureVectorRequest) -> DetectionResult:
        if not day.quality.usable_day:
            return DetectionResult(tier=Tier.TIER_0, composite_z=0.0)

        keys, row = _flatten_configured_feature_groups(day.feature_groups, self._metric_keys)
        if self._baseline_stats is None:
            self._baseline_stats = self._baseline.observe(keys, row)
            return DetectionResult(tier=Tier.TIER_0, composite_z=0.0)

        score = score_day(
            metric_keys=keys,
            values=row,
            baseline=self._baseline_stats,
            directions_by_metric=self._directions_by_metric,
        )
        composite = score.composite_z
        self._tier1_run = self._tier1_run + 1 if composite > self._config.cusum.h_composite else 0
        tier = (
            Tier.TIER_1 if self._tier1_run >= self._config.tiers.tier1_sustain_days else Tier.TIER_0
        )
        return DetectionResult(tier=tier, composite_z=composite)
