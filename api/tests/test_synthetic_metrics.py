from datetime import date

import pytest

from app.detection.types import Tier
from app.synthetic.metrics import (
    count_users_ever_at_tier,
    derive_minimum_detectable_drift,
    pct_user_weeks_at_or_above_tier,
    pct_users_ever_at_tier,
    summarize_time_to_detection,
    time_to_detection,
    wilson_interval,
)

T0, T1, T2 = Tier.TIER_0, Tier.TIER_1, Tier.TIER_2


@pytest.mark.synthetic
@pytest.mark.unit
def test_pct_users_ever_at_tier_on_hand_built_timelines() -> None:
    timelines = [
        [T0, T0, T0],  # never escalates
        [T0, T1, T0],  # reaches Tier 1
        [T0, T1, T2],  # reaches Tier 2
        [T2, T2, T2],  # reaches Tier 2
    ]

    assert pct_users_ever_at_tier(timelines, Tier.TIER_2) == 50.0
    assert pct_users_ever_at_tier(timelines, Tier.TIER_1) == 75.0
    assert pct_users_ever_at_tier([], Tier.TIER_2) == 0.0


@pytest.mark.synthetic
@pytest.mark.unit
def test_pct_user_weeks_at_or_above_tier_on_hand_built_timelines() -> None:
    timelines = [
        [
            (date(2026, 1, 5), T0),  # ISO week 2
            (date(2026, 1, 6), T1),  # week 2 touches Tier 1+
            (date(2026, 1, 12), T0),  # ISO week 3, quiet
        ],
        [
            (date(2026, 1, 5), T2),  # separate user's week 2 touches Tier 1+
            (date(2026, 1, 13), T0),  # separate user's week 3, quiet
        ],
    ]

    assert pct_user_weeks_at_or_above_tier(timelines, Tier.TIER_1) == 50.0
    assert pct_user_weeks_at_or_above_tier(timelines, Tier.TIER_2) == 25.0
    assert pct_user_weeks_at_or_above_tier([], Tier.TIER_1) == 0.0


@pytest.mark.synthetic
@pytest.mark.unit
def test_time_to_detection_counts_days_from_onset() -> None:
    # onset at index 2; first Tier 2 at index 5 -> 3 days.
    timeline = [T0, T0, T0, T1, T1, T2, T2]
    assert time_to_detection(timeline, onset_day=2) == 3

    # Tier 2 before onset does not count; only on/after onset.
    assert time_to_detection([T2, T0, T0, T2], onset_day=2) == 1

    # never detected on/after onset
    assert time_to_detection([T0, T0, T1, T1], onset_day=2) is None


@pytest.mark.synthetic
@pytest.mark.unit
def test_summarize_time_to_detection_known_answers() -> None:
    summary = summarize_time_to_detection([10, 50, None, 20, 30, 40], within_days=42)

    assert summary["cohort_size"] == 6
    assert summary["detected_count"] == 5
    assert summary["detection_rate_pct"] == pytest.approx(83.3333333333)
    assert summary["median_days"] == 30.0
    assert summary["p90_days"] == 50.0
    # 10, 20, 30, and 40 are within 42; 50 is not -> 4/6.
    assert summary["pct_detected_within_42d"] == pytest.approx(66.6666666667)


@pytest.mark.synthetic
@pytest.mark.unit
def test_summarize_time_to_detection_empty_cohort() -> None:
    summary = summarize_time_to_detection([])

    assert summary["cohort_size"] == 0
    assert summary["detected_count"] == 0
    assert summary["median_days"] is None
    assert summary["p90_days"] is None
    assert summary["detection_rate_pct"] == 0.0


@pytest.mark.synthetic
@pytest.mark.unit
def test_wilson_interval_known_values() -> None:
    # Classic Wilson score checks (percent units), 95% confidence.
    lo, hi = wilson_interval(1, 100)
    assert lo == pytest.approx(0.18, abs=0.02)
    assert hi == pytest.approx(5.45, abs=0.02)

    lo, hi = wilson_interval(2, 50)
    assert lo == pytest.approx(1.10, abs=0.02)
    assert hi == pytest.approx(13.46, abs=0.02)

    lo, hi = wilson_interval(0, 50)
    assert lo == 0.0
    assert hi == pytest.approx(7.13, abs=0.02)


@pytest.mark.synthetic
@pytest.mark.unit
def test_wilson_interval_edge_cases() -> None:
    # Empty denominator: the rate is unknown, so the interval is vacuous.
    assert wilson_interval(0, 0) == (0.0, 100.0)

    # All successes stay within [0, 100] and the interval brackets 100%.
    lo, hi = wilson_interval(50, 50)
    assert 0.0 <= lo <= 100.0
    assert hi == 100.0

    with pytest.raises(ValueError):
        wilson_interval(5, 3)
    with pytest.raises(ValueError):
        wilson_interval(-1, 3)


@pytest.mark.synthetic
@pytest.mark.unit
def test_count_users_ever_at_tier_returns_numerator_and_denominator() -> None:
    timelines = [
        [T0, T0, T0],
        [T0, T1, T0],
        [T0, T1, T2],
        [T2, T2, T2],
    ]

    assert count_users_ever_at_tier(timelines, Tier.TIER_2) == (2, 4)
    assert count_users_ever_at_tier(timelines, Tier.TIER_1) == (3, 4)
    assert count_users_ever_at_tier([], Tier.TIER_2) == (0, 0)


@pytest.mark.synthetic
@pytest.mark.unit
def test_summarize_time_to_detection_includes_counts_and_ci_bounds() -> None:
    summary = summarize_time_to_detection([10, 50, None, 20, 30, 40], within_days=42)

    assert summary["detected_within_42d_count"] == 4
    detection_ci = summary["detection_rate_ci95_pct"]
    within_ci = summary["pct_detected_within_42d_ci95"]
    assert detection_ci == pytest.approx(list(wilson_interval(5, 6)))
    assert within_ci == pytest.approx(list(wilson_interval(4, 6)))
    assert detection_ci[0] <= summary["detection_rate_pct"] <= detection_ci[1]
    assert within_ci[0] <= summary["pct_detected_within_42d"] <= within_ci[1]


@pytest.mark.synthetic
@pytest.mark.unit
def test_derive_minimum_detectable_drift_uses_first_80_percent_hit() -> None:
    sweep = [
        {"magnitude_sigma": 0.5, "detection_rate_pct": 25.0},
        {"magnitude_sigma": 0.75, "detection_rate_pct": 79.9},
        {"magnitude_sigma": 1.0, "detection_rate_pct": 80.0},
        {"magnitude_sigma": 1.25, "detection_rate_pct": 100.0},
    ]

    assert derive_minimum_detectable_drift(sweep) == 1.0
    assert derive_minimum_detectable_drift(sweep, threshold_pct=90.0) == 1.25
    assert derive_minimum_detectable_drift(sweep, threshold_pct=101.0) is None
