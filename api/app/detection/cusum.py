"""CUSUM accumulators for sustained drift evidence."""

from __future__ import annotations

import math
from dataclasses import dataclass, field


@dataclass
class CusumAccumulator:
    """One-sided CUSUM with an optional mirrored side for ambiguous metrics."""

    threshold_h: float
    allowance_k: float = 0.5
    two_sided: bool = False
    _positive_level: float = field(default=0.0, init=False, repr=False)
    _negative_level: float = field(default=0.0, init=False, repr=False)

    def __post_init__(self) -> None:
        if not math.isfinite(self.threshold_h) or self.threshold_h <= 0.0:
            raise ValueError("CUSUM threshold_h must be a finite positive number.")
        if not math.isfinite(self.allowance_k) or self.allowance_k < 0.0:
            raise ValueError("CUSUM allowance_k must be a finite non-negative number.")

    def observe(self, z_score: float) -> bool:
        """Add one z-score and return whether the accumulator is in alarm."""

        if not math.isfinite(z_score):
            raise ValueError("CUSUM input z_score must be finite.")

        self._positive_level = max(0.0, self._positive_level + z_score - self.allowance_k)
        if self.two_sided:
            self._negative_level = max(0.0, self._negative_level - z_score - self.allowance_k)
        else:
            self._negative_level = 0.0
        return self.alarmed

    def reset(self) -> None:
        """Clear accumulated evidence."""

        self._positive_level = 0.0
        self._negative_level = 0.0

    @property
    def positive_level(self) -> float:
        return self._positive_level

    @property
    def negative_level(self) -> float:
        return self._negative_level

    @property
    def level(self) -> float:
        return max(self._positive_level, self._negative_level)

    @property
    def alarmed(self) -> bool:
        return self._positive_level >= self.threshold_h or (
            self.two_sided and self._negative_level >= self.threshold_h
        )
