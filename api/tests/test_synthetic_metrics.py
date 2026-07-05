import pytest

from app.synthetic.detector import Tier
from app.synthetic.metrics import (
    pct_users_ever_at_tier,
    summarize_time_to_detection,
    time_to_detection,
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
    summary = summarize_time_to_detection([10, 50, None, 20], within_days=42)

    assert summary["cohort_size"] == 4
    assert summary["detected_count"] == 3
    assert summary["detection_rate_pct"] == 75.0
    assert summary["median_days"] == 20.0
    # 10 and 20 are within 42; 50 is not -> 2/4 = 50%.
    assert summary["pct_detected_within_42d"] == 50.0


@pytest.mark.synthetic
@pytest.mark.unit
def test_summarize_time_to_detection_empty_cohort() -> None:
    summary = summarize_time_to_detection([])

    assert summary["cohort_size"] == 0
    assert summary["detected_count"] == 0
    assert summary["median_days"] is None
    assert summary["detection_rate_pct"] == 0.0
