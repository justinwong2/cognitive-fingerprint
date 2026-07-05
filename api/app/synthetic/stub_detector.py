"""Naive z-score stub detector (``stub-zscore-v0``).

Explicitly untuned. It freezes a per-metric mean/SD baseline on the first N
usable days, then scores each later usable day by the mean absolute z across the
18 metrics, smoothed over a rolling window of usable days, and maps sustained
exceedances to tiers. Its confound behavior is expected to be poor — that gap is
the motivation for the real M3 detector, not a bug to hide.
"""

from __future__ import annotations

from collections import deque

import numpy as np

from app.db.models import FeatureGroups
from app.routes.daily_features import DailyFeatureVectorRequest
from app.synthetic.config import StubDetectorConfig
from app.synthetic.detector import Tier, TierState

# Guards divide-by-zero when a metric has (near) zero baseline spread.
_SD_FLOOR = 1e-9

DETECTOR_NAME = "stub-zscore-v0"


def flatten_feature_groups(feature_groups: FeatureGroups) -> tuple[list[str], list[float]]:
    """Flatten nested feature groups into a deterministic (keys, values) pair.

    Keys are ``"group.metric"`` sorted so a user's vector ordering is stable
    across days regardless of dict insertion order.
    """

    keys: list[str] = []
    values: list[float] = []
    for group in sorted(feature_groups):
        metrics = feature_groups[group]
        for metric in sorted(metrics):
            keys.append(f"{group}.{metric}")
            values.append(float(metrics[metric]))
    return keys, values


class ZScoreStubDetector:
    """Streaming z-score stub implementing the :class:`Detector` protocol."""

    name = DETECTOR_NAME

    def __init__(self, config: StubDetectorConfig) -> None:
        self._config = config
        self.start_user()

    def start_user(self) -> None:
        self._metric_keys: list[str] | None = None
        self._baseline_rows: list[list[float]] = []
        self._means: np.ndarray | None = None
        self._sds: np.ndarray | None = None
        self._rolling: deque[float] = deque(maxlen=self._config.rolling_window_days)
        self._tier1_run = 0
        self._tier2_run = 0

    def observe_day(self, day: DailyFeatureVectorRequest) -> TierState:
        # Thin/absent days never contribute to baseline or scoring (slice 2 emits
        # them; slice 1 does not, but skipping here keeps the seam forward-safe).
        if not day.quality.usable_day:
            return TierState(Tier.TIER_0, 0.0)

        keys, row = flatten_feature_groups(day.feature_groups)
        if self._metric_keys is None:
            self._metric_keys = keys

        # Still collecting the frozen baseline window.
        if self._means is None:
            self._baseline_rows.append(row)
            if len(self._baseline_rows) >= self._config.baseline_usable_days:
                self._freeze_baseline()
            return TierState(Tier.TIER_0, 0.0)

        composite = self._composite_score(row)
        self._rolling.append(composite)
        rolling_mean = float(np.mean(self._rolling))

        self._tier2_run = self._tier2_run + 1 if rolling_mean > self._config.tier2_threshold else 0
        self._tier1_run = self._tier1_run + 1 if rolling_mean > self._config.tier1_threshold else 0

        if self._tier2_run >= self._config.tier2_sustain_days:
            tier = Tier.TIER_2
        elif self._tier1_run >= self._config.tier1_sustain_days:
            tier = Tier.TIER_1
        else:
            tier = Tier.TIER_0
        return TierState(tier, rolling_mean)

    def _freeze_baseline(self) -> None:
        matrix = np.asarray(self._baseline_rows, dtype=float)
        self._means = matrix.mean(axis=0)
        sds = matrix.std(axis=0, ddof=0)
        self._sds = np.where(sds < _SD_FLOOR, _SD_FLOOR, sds)

    def _composite_score(self, row: list[float]) -> float:
        assert self._means is not None and self._sds is not None
        z = (np.asarray(row, dtype=float) - self._means) / self._sds
        return float(np.mean(np.abs(z)))
