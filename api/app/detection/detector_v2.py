"""Streaming drift detector v2: whitened, group-pooled, direction-corrected.

Structural fixes over ``drift-detector-v1`` (M3 rework task C2, findings R3):

1. **Whitening** - per-feature AR(1) coefficients are fitted on the baseline
   window and all evidence accumulates standardized innovations
   ``(z_t - phi * z_prev) / sqrt(1 - phi^2)`` instead of raw z-scores, so the
   world's sticky "tired week" autocorrelation no longer pumps evidence into
   the accumulators.
2. **Group-pooled evidence (detect-then-fuse at the group level)** - drift
   evidence per feature group is one CUSUM over the group's mean
   direction-corrected whitened z (standardized against its baseline-window
   distribution). Pooling before accumulation averages away per-metric white
   noise while the shared domain signal survives - a single metric's whitened
   innovations are mostly measurement noise and can never accumulate
   spec-level drift alone. The tier machine reports a group as drifting when
   the group CUSUM alarms (``cusum.h_feature`` is the group-evidence
   threshold).
3. **Direction-corrected one-sided composite** - the overall composite is the
   same pooled statistic over the multisignal-eligible metrics (benign
   improvement subtracts evidence instead of adding it); the ill-conditioned
   Mahalanobis-with-in-sample-reference construction is gone entirely. Since
   iteration 7 the composite is common-mode rejected exactly like the group
   evidence (see point 6), so Tier 1 cannot be raised by a whole-person
   low-energy stretch either.
4. **Winsorization** - whitened z-scores are clipped at +/-4 before any
   pooling or accumulation, so rare whole-day outliers cannot punch large
   increments into the CUSUMs.
5. **Regularized pooled reference SDs (v2.1 calibration fix)** - the pooled
   reference SDs are estimated from only ``baseline_usable_days - 1``
   innovation samples, so the naive in-sample estimate has heavy chi
   sampling error: users whose estimate lands low run chronically hot and
   cross any threshold given enough days (the M3-rework campaign's binding
   false-positive constraint). v2.1 standardizes evidence against a one-sided
   upper confidence bound on the reference SD (sample SD inflated by
   ``sqrt(df / chi2_p(df))`` at ``p = 1 - REFERENCE_SD_CONFIDENCE``,
   Wilson-Hilferty closed form), which removes the chronically-hot tail at
   the cost of a uniform, threshold-absorbable deflation of everyone's
   evidence scale.
6. **Common-mode rejection (v2 iteration 6)** - groups excluded from the
   multi-signal gate (usage: global-only, drift-blind by the product
   hypothesis) form a common-mode reference channel. Each eligible group's
   pooled evidence is regressed on that channel over the baseline window and
   the detector accumulates the RESIDUAL, so the shared sticky "energy"
   latent (tired weeks, illness) cancels out of domain evidence while
   domain-structured drift - which never touches the reference channel -
   passes through untouched. This is the detector-side mirror of the oracle's
   winning per-domain AND rule.

Everything else (baseline freeze length, tier state machine, group gates,
recovery) reuses the existing config and tier machinery, so the same
``detection.yaml`` knob families tune both detectors.
``per_feature_cusum_levels`` in results reports the GROUP accumulator levels
keyed by group name (v2 keeps no per-metric accumulators).
"""

from __future__ import annotations

import math

import numpy as np

from app.detection.config import DetectionConfig, Direction
from app.detection.cusum import CusumAccumulator
from app.detection.detector import _configured_metric_keys, _flatten_configured_feature_groups
from app.detection.scoring import direction_by_metric
from app.detection.tiers import TierStateMachine, TierUpdate
from app.detection.types import DetectionResult
from app.routes.daily_features import DailyFeatureVectorRequest

DETECTOR_NAME = "drift-detector-v2"

WINSOR_LIMIT_Z = 4.0
# AR(1) fit on ~21 baseline days is noisy (SE ~ 0.22); clamp to a stable range.
MIN_AR_COEFFICIENT = 0.0
MAX_AR_COEFFICIENT = 0.90
# v2.1: pooled reference SDs use a one-sided upper confidence bound at this
# level. Calibration robustness, not a tuned knob - sweeps tune thresholds.
REFERENCE_SD_CONFIDENCE = 0.90
_REFERENCE_TAIL_Z = -1.2815515655446004  # Phi^{-1}(1 - REFERENCE_SD_CONFIDENCE)
# Common-mode regression coefficients are one 41-sample estimate per group;
# clamp to a physical range (never negative, never more than 2x the channel).
MAX_COMMON_MODE_BETA = 2.0


class _WhitenedBaseline:
    """Frozen v2 baseline: means/SDs, per-feature AR(1), pooled references."""

    def __init__(
        self,
        *,
        metric_keys: tuple[str, ...],
        corrected_sign: np.ndarray,
        group_indices: dict[str, list[int]],
        common_mode_groups: frozenset[str],
        common_mode_indices: list[int],
        rows: list[list[float]],
        sd_floor: float,
    ) -> None:
        matrix = np.asarray(rows, dtype=np.float64)
        self.metric_keys = metric_keys
        self.means = matrix.mean(axis=0)
        self.sds = np.maximum(matrix.std(axis=0, ddof=0), sd_floor)

        z_matrix = (matrix - self.means) / self.sds
        self.ar_coefficients = np.asarray(
            [_lag1_autocorrelation(z_matrix[:, i]) for i in range(z_matrix.shape[1])],
            dtype=np.float64,
        )
        self.innovation_scales = np.sqrt(1.0 - self.ar_coefficients**2)

        # Pooled references: distribution of direction-corrected mean whitened
        # z over the baseline window itself (linear statistics - no
        # Mahalanobis minimum-collapse pathology), overall and per group.
        innovations = (z_matrix[1:] - self.ar_coefficients * z_matrix[:-1]) / (
            self.innovation_scales
        )
        innovations = np.clip(innovations, -WINSOR_LIMIT_Z, WINSOR_LIMIT_Z)
        corrected = innovations * corrected_sign

        common_series: np.ndarray | None = None
        common_variance = 0.0
        if common_mode_indices:
            common_series = corrected[:, common_mode_indices].mean(axis=1)
            common_variance = float(common_series.var(ddof=0))

        def fit_beta(series: np.ndarray) -> float:
            if common_series is None or common_variance <= 1e-12:
                return 0.0
            centered_common = common_series - common_series.mean()
            covariance = float(np.mean((series - series.mean()) * centered_common))
            return min(max(covariance / common_variance, 0.0), MAX_COMMON_MODE_BETA)

        def reject(series: np.ndarray, beta: float) -> np.ndarray:
            if beta > 0.0 and common_series is not None:
                return series - beta * common_series
            return series

        # Iteration 7: the composite pools multisignal-ELIGIBLE metrics only
        # and is common-mode rejected like the groups, so a whole-person
        # low-energy stretch cannot raise even Tier 1. With no common-mode
        # channel configured this reduces to the all-metric unrejected pool.
        composite_indices = [
            index for index in range(len(metric_keys)) if index not in set(common_mode_indices)
        ] or list(range(len(metric_keys)))
        self.composite_indices = composite_indices
        composite_series = corrected[:, composite_indices].mean(axis=1)
        self.composite_beta = fit_beta(composite_series)
        composite_series = reject(composite_series, self.composite_beta)
        self.composite_reference_mean = float(composite_series.mean())
        self.composite_reference_sd = _regularized_reference_sd(composite_series, sd_floor)

        self.common_mode_betas: dict[str, float] = {}
        self.group_reference: dict[str, tuple[float, float]] = {}
        for group, indices in group_indices.items():
            series = corrected[:, indices].mean(axis=1)
            beta = 0.0 if group in common_mode_groups else fit_beta(series)
            series = reject(series, beta)
            self.common_mode_betas[group] = beta
            self.group_reference[group] = (
                float(series.mean()),
                _regularized_reference_sd(series, sd_floor),
            )


def _chi_square_lower_quantile(df: float) -> float:
    """Chi-square quantile at ``p = 1 - REFERENCE_SD_CONFIDENCE`` (Wilson-Hilferty).

    Closed-form approximation (no scipy): accurate to <1% for df >= 3 and
    conservatively small below that, which only inflates the SD bound further
    on absurdly short baselines.
    """
    cube_root = 1.0 - 2.0 / (9.0 * df) + _REFERENCE_TAIL_Z * math.sqrt(2.0 / (9.0 * df))
    return df * cube_root**3


def _regularized_reference_sd(series: np.ndarray, sd_floor: float) -> float:
    """One-sided upper confidence bound on the series SD (v2.1 calibration).

    ``sd_up = s * sqrt(df / chi2_p(df))`` bounds the true SD from above with
    ``REFERENCE_SD_CONFIDENCE`` probability, so at most ``1 - confidence`` of
    users standardize evidence against an underestimated scale - the
    chronically-hot-user tail the naive in-sample estimate produces.
    """
    n = series.shape[0]
    if n < 2:
        return sd_floor
    df = float(n - 1)
    quantile = _chi_square_lower_quantile(df)
    if quantile <= 0.0 or not math.isfinite(quantile):
        return sd_floor
    sample_sd = float(series.std(ddof=1))
    return max(sample_sd * math.sqrt(df / quantile), sd_floor)


def _lag1_autocorrelation(series: np.ndarray) -> float:
    if series.shape[0] < 3:
        return 0.0
    head, tail = series[:-1], series[1:]
    denom = float(np.sqrt(np.sum(head * head) * np.sum(tail * tail)))
    if denom <= 0.0 or not math.isfinite(denom):
        return 0.0
    phi = float(np.sum(head * tail) / denom)
    return min(max(phi, MIN_AR_COEFFICIENT), MAX_AR_COEFFICIENT)


class DriftDetectorV2:
    """Whitened/direction-corrected detector behind the ``Detector`` protocol."""

    name = DETECTOR_NAME

    def __init__(self, config: DetectionConfig) -> None:
        self._config = config
        self._metric_keys = _configured_metric_keys(config)
        self._directions_by_metric = direction_by_metric(config.metrics)
        # Sign vector: +1 where higher is worse, -1 where lower is worse. BOTH
        # metrics keep +1 (their pooled contribution is direction-agnostic).
        self._corrected_sign = np.asarray(
            [
                -1.0 if self._directions_by_metric[key] == Direction.LOWER_WORSE else 1.0
                for key in self._metric_keys
            ],
            dtype=np.float64,
        )
        self._group_indices: dict[str, list[int]] = {}
        for index, key in enumerate(self._metric_keys):
            group = key.split(".", maxsplit=1)[0]
            self._group_indices.setdefault(group, []).append(index)
        # Multisignal-excluded groups are the common-mode reference channel.
        self._common_mode_groups = frozenset(
            group
            for group in self._group_indices
            if not config.feature_groups[group].counts_toward_multisignal
        )
        self._common_mode_indices = [
            index for group in self._common_mode_groups for index in self._group_indices[group]
        ]
        self.start_user()

    def start_user(self) -> None:
        self._baseline_rows: list[list[float]] = []
        self._baseline: _WhitenedBaseline | None = None
        self._previous_z: np.ndarray | None = None
        # Group-evidence CUSUMs on pooled whitened z; h_feature gates them.
        self._group_cusums = {
            group: CusumAccumulator(
                threshold_h=self._config.cusum.h_feature,
                allowance_k=self._config.cusum.allowance_k,
            )
            for group in self._group_indices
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
        if self._baseline is None:
            self._baseline_rows.append(row)
            if len(self._baseline_rows) >= self._config.baseline.baseline_usable_days:
                self._baseline = _WhitenedBaseline(
                    metric_keys=self._metric_keys,
                    corrected_sign=self._corrected_sign,
                    group_indices=self._group_indices,
                    common_mode_groups=self._common_mode_groups,
                    common_mode_indices=self._common_mode_indices,
                    rows=self._baseline_rows,
                    sd_floor=self._config.baseline.sd_floor,
                )
                self._baseline_rows = []
            return self._result(
                self._tiers.snapshot(
                    composite_z=0.0,
                    feature_cusum_alarms=self._feature_alarm_states(),
                )
            )

        raw_z = (np.asarray(row, dtype=np.float64) - self._baseline.means) / self._baseline.sds
        if self._previous_z is None:
            # First post-freeze day has no predecessor to whiten against.
            self._previous_z = raw_z
            return self._result(
                self._tiers.snapshot(
                    composite_z=0.0,
                    feature_cusum_alarms=self._feature_alarm_states(),
                )
            )

        innovations = (
            raw_z - self._baseline.ar_coefficients * self._previous_z
        ) / self._baseline.innovation_scales
        innovations = np.clip(innovations, -WINSOR_LIMIT_Z, WINSOR_LIMIT_Z)
        self._previous_z = raw_z

        corrected = innovations * self._corrected_sign
        # Standardized pooled statistics are clipped too: one messy day may
        # contribute at most WINSOR_LIMIT_Z to any accumulator.
        common_level = (
            float(corrected[self._common_mode_indices].mean()) if self._common_mode_indices else 0.0
        )
        composite_pooled = (
            float(corrected[self._baseline.composite_indices].mean())
            - self._baseline.composite_beta * common_level
        )
        composite_z = float(
            np.clip(
                (composite_pooled - self._baseline.composite_reference_mean)
                / self._baseline.composite_reference_sd,
                -WINSOR_LIMIT_Z,
                WINSOR_LIMIT_Z,
            )
        )
        group_z_scores: dict[str, float] = {}
        for group, indices in self._group_indices.items():
            reference_mean, reference_sd = self._baseline.group_reference[group]
            beta = self._baseline.common_mode_betas[group]
            pooled = float(corrected[indices].mean()) - beta * common_level
            group_z = float(
                np.clip(
                    (pooled - reference_mean) / reference_sd,
                    -WINSOR_LIMIT_Z,
                    WINSOR_LIMIT_Z,
                )
            )
            group_z_scores[group] = group_z
            self._group_cusums[group].observe(group_z)
        self._composite_cusum.observe(composite_z)

        tier_update = self._tiers.observe_usable_day(
            user_id=day.user_id,
            observed_on=day.date,
            composite_z=composite_z,
            composite_alarmed=self._composite_cusum.alarmed,
            feature_cusum_alarms=self._feature_alarm_states(),
        )
        if tier_update.recovery_reset:
            self._reset_cusums()

        return self._result(tier_update, group_z_scores=group_z_scores)

    def _feature_alarm_states(self) -> dict[str, bool]:
        # The tier machine counts alarmed metrics per group; v2's group
        # evidence is the pooled group CUSUM, so a group's metrics report its
        # alarm state collectively.
        return {
            key: self._group_cusums[key.split(".", maxsplit=1)[0]].alarmed
            for key in self._metric_keys
        }

    def _reset_cusums(self) -> None:
        self._composite_cusum.reset()
        for accumulator in self._group_cusums.values():
            accumulator.reset()

    def _result(
        self,
        tier_update: TierUpdate,
        *,
        group_z_scores: dict[str, float] | None = None,
    ) -> DetectionResult:
        return DetectionResult(
            tier=tier_update.tier,
            composite_z=tier_update.composite_z,
            feature_group_drift_status=tier_update.feature_group_drift_status,
            drifting_feature_groups=tier_update.drifting_feature_groups,
            per_feature_cusum_levels={
                group: accumulator.level for group, accumulator in self._group_cusums.items()
            },
            group_z_scores=group_z_scores or {},
            open_episode=tier_update.open_episode,
            recovery_reset=tier_update.recovery_reset,
        )


__all__ = ["DETECTOR_NAME", "DriftDetectorV2"]
