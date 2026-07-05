"""Slice-1 evaluation metrics over per-user tier timelines.

Thin on purpose: false-positive rate on the stable cohort and time-to-detection
on the drift cohort. Slice 4 adds user-week rates, p90, the confound pair, and
the MDD sweep. These stay pure functions so that slice can extend them under
unit tests with hand-built timelines.
"""

from __future__ import annotations

from statistics import median

from app.synthetic.detector import Tier


def pct_users_ever_at_tier(timelines: list[list[Tier]], tier: Tier) -> float:
    """Percent of users whose timeline ever reaches ``tier`` or higher."""

    if not timelines:
        return 0.0
    hits = sum(1 for timeline in timelines if any(t >= tier for t in timeline))
    return 100.0 * hits / len(timelines)


def time_to_detection(timeline: list[Tier], onset_day: int) -> int | None:
    """Days from ``onset_day`` to the first Tier 2 at or after onset.

    Returns ``None`` if the user never reaches Tier 2 on/after onset.
    """

    for day_index in range(onset_day, len(timeline)):
        if timeline[day_index] >= Tier.TIER_2:
            return day_index - onset_day
    return None


def summarize_time_to_detection(
    detections: list[int | None],
    *,
    within_days: int = 42,
) -> dict[str, float | int | None]:
    """Summarize a drift cohort's detection delays."""

    detected = [d for d in detections if d is not None]
    total = len(detections)
    return {
        "cohort_size": total,
        "detected_count": len(detected),
        "detection_rate_pct": (100.0 * len(detected) / total) if total else 0.0,
        "median_days": float(median(detected)) if detected else None,
        f"pct_detected_within_{within_days}d": (
            100.0 * sum(1 for d in detected if d <= within_days) / total if total else 0.0
        ),
    }
