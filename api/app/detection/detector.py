"""Streaming drift detector assembly for the Milestone 3 detection engine."""

from __future__ import annotations

from app.db.models import FeatureGroups
from app.detection.baseline import BaselineAccumulator, BaselineStats
from app.detection.config import DetectionConfig, Direction
from app.detection.cusum import CusumAccumulator
from app.detection.scoring import direction_by_metric, score_day
from app.detection.tiers import TierStateMachine, TierUpdate
from app.detection.types import DetectionResult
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
        self._feature_cusums = {
            key: CusumAccumulator(
                threshold_h=self._config.cusum.h_feature,
                allowance_k=self._config.cusum.allowance_k,
                two_sided=self._directions_by_metric[key] == Direction.BOTH,
            )
            for key in self._metric_keys
        }
        self._composite_cusum = CusumAccumulator(
            threshold_h=self._config.cusum.h_composite,
            allowance_k=self._config.cusum.allowance_k,
        )
        self._tiers = TierStateMachine(self._config)

    def observe_day(self, day: DailyFeatureVectorRequest) -> DetectionResult:
        if not day.quality.usable_day:
            return self._result(
                self._tiers.observe_thin_day(
                    feature_cusum_alarms=self._feature_alarm_states(),
                )
            )

        keys, row = _flatten_configured_feature_groups(day.feature_groups, self._metric_keys)
        if self._baseline_stats is None:
            self._baseline_stats = self._baseline.observe(keys, row)
            return self._result(
                self._tiers.snapshot(
                    composite_z=0.0,
                    feature_cusum_alarms=self._feature_alarm_states(),
                )
            )

        score = score_day(
            metric_keys=keys,
            values=row,
            baseline=self._baseline_stats,
            directions_by_metric=self._directions_by_metric,
        )
        for key in keys:
            self._feature_cusums[key].observe(score.corrected_z_scores[key])
        self._composite_cusum.observe(score.composite_z)

        tier_update = self._tiers.observe_usable_day(
            user_id=day.user_id,
            observed_on=day.date,
            composite_z=score.composite_z,
            composite_alarmed=self._composite_cusum.alarmed,
            feature_cusum_alarms=self._feature_alarm_states(),
        )
        if tier_update.recovery_reset:
            self._reset_cusums()

        return self._result(tier_update)

    def _feature_alarm_states(self) -> dict[str, bool]:
        return {key: accumulator.alarmed for key, accumulator in self._feature_cusums.items()}

    def _reset_cusums(self) -> None:
        self._composite_cusum.reset()
        for accumulator in self._feature_cusums.values():
            accumulator.reset()

    def _result(self, tier_update: TierUpdate) -> DetectionResult:
        return DetectionResult(
            tier=tier_update.tier,
            composite_z=tier_update.composite_z,
            composite_cusum_level=self._composite_cusum.level,
            feature_group_drift_status=tier_update.feature_group_drift_status,
            drifting_feature_groups=tier_update.drifting_feature_groups,
            per_feature_cusum_levels={
                key: accumulator.level for key, accumulator in self._feature_cusums.items()
            },
            open_episode=tier_update.open_episode,
            recovery_reset=tier_update.recovery_reset,
        )
