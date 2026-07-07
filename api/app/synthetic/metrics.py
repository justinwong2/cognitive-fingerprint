"""Pure evaluation metrics over per-user tier timelines.

The harness keeps streaming and generation concerns elsewhere; this module owns
the hand-testable math for false positives, time-to-detection, and the MDD
sweep.
"""

from __future__ import annotations

from datetime import date
from math import ceil, sqrt
from statistics import NormalDist, median
from typing import Any, TypedDict

from app.detection.types import Tier

TierTimeline = list[tuple[date, Tier]]


class SweepPoint(TypedDict):
    """One row of the minimum-detectable-drift sweep curve."""

    magnitude_sigma: float
    detection_rate_pct: float
    detected_within_count: int
    cohort_size: int
    detection_rate_ci95_pct: list[float]


def wilson_interval(
    successes: int,
    n: int,
    confidence: float = 0.95,
) -> tuple[float, float]:
    """Wilson score interval for a binomial rate, in percent units.

    An empty denominator carries no information, so the interval is the vacuous
    ``(0.0, 100.0)``. Closed-form; no scipy dependency.
    """

    if n <= 0:
        return (0.0, 100.0)
    if successes < 0 or successes > n:
        raise ValueError(f"successes must be within [0, {n}], got {successes}")

    z = NormalDist().inv_cdf(0.5 + confidence / 2.0)
    p_hat = successes / n
    z_sq = z * z
    denom = 1.0 + z_sq / n
    center = (p_hat + z_sq / (2.0 * n)) / denom
    half_width = (z / denom) * sqrt(p_hat * (1.0 - p_hat) / n + z_sq / (4.0 * n * n))
    lower = max(0.0, center - half_width)
    upper = min(1.0, center + half_width)
    return (100.0 * lower, 100.0 * upper)


def count_users_ever_at_tier(timelines: list[list[Tier]], tier: Tier) -> tuple[int, int]:
    """Numerator/denominator behind :func:`pct_users_ever_at_tier`."""

    hits = sum(1 for timeline in timelines if any(t >= tier for t in timeline))
    return hits, len(timelines)


def pct_users_ever_at_tier(timelines: list[list[Tier]], tier: Tier) -> float:
    """Percent of users whose timeline ever reaches ``tier`` or higher."""

    hits, total = count_users_ever_at_tier(timelines, tier)
    if total == 0:
        return 0.0
    return 100.0 * hits / total


def pct_user_weeks_at_or_above_tier(timelines: list[TierTimeline], tier: Tier) -> float:
    """Percent of emitted user-weeks that contain at least one day at ``tier`` or higher."""

    total_user_weeks = 0
    hit_user_weeks = 0
    for timeline in timelines:
        weeks: dict[tuple[int, int], bool] = {}
        for observed_date, observed_tier in timeline:
            iso = observed_date.isocalendar()
            week_key = (iso.year, iso.week)
            weeks[week_key] = weeks.get(week_key, False) or observed_tier >= tier

        total_user_weeks += len(weeks)
        hit_user_weeks += sum(1 for touched in weeks.values() if touched)

    if total_user_weeks == 0:
        return 0.0
    return 100.0 * hit_user_weeks / total_user_weeks


def time_to_detection(timeline: list[Tier], onset_day: int) -> int | None:
    """Days from ``onset_day`` to the first Tier 2 at or after onset.

    Returns ``None`` if the user never reaches Tier 2 on/after onset.
    """

    for day_index in range(onset_day, len(timeline)):
        if timeline[day_index] >= Tier.TIER_2:
            return day_index - onset_day
    return None


def _nearest_rank_percentile(values: list[int], percentile: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    index = max(0, min(len(ordered) - 1, ceil((percentile / 100.0) * len(ordered)) - 1))
    return float(ordered[index])


def summarize_time_to_detection(
    detections: list[int | None],
    *,
    within_days: int = 42,
) -> dict[str, Any]:
    """Summarize a drift cohort's detection delays, with counts and 95% CIs."""

    detected = [d for d in detections if d is not None]
    total = len(detections)
    within_count = sum(1 for d in detected if d <= within_days)
    return {
        "cohort_size": total,
        "detected_count": len(detected),
        "detection_rate_pct": (100.0 * len(detected) / total) if total else 0.0,
        "detection_rate_ci95_pct": list(wilson_interval(len(detected), total)),
        "median_days": float(median(detected)) if detected else None,
        "p90_days": _nearest_rank_percentile(detected, 90.0),
        f"pct_detected_within_{within_days}d": (100.0 * within_count / total if total else 0.0),
        f"detected_within_{within_days}d_count": within_count,
        f"pct_detected_within_{within_days}d_ci95": list(wilson_interval(within_count, total)),
    }


def derive_minimum_detectable_drift(
    sweep: list[SweepPoint],
    *,
    threshold_pct: float = 80.0,
) -> float | None:
    """Smallest drift magnitude whose detection rate reaches ``threshold_pct``."""

    for point in sorted(sweep, key=lambda item: item["magnitude_sigma"]):
        if point["detection_rate_pct"] >= threshold_pct:
            return point["magnitude_sigma"]
    return None
