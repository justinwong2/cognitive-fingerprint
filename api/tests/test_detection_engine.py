from datetime import date, timedelta

import pytest

from app.detection.engine import DriftDetector
from app.detection.models import DailyFeatureVector, StoredDailyFeatureVector


def _payload(day: date, *, shifted: bool = False, usable: bool = True) -> DailyFeatureVector:
    offset = 40.0 if shifted else 0.0
    return DailyFeatureVector(
        user_id="usr_demo_001",
        device_id="dev_demo_001",
        date=day,
        schema_version="2026-07-04",
        feature_groups={
            "keystroke": {
                "flight_time_median_ms": 120.0 + offset,
                "typing_speed_keys_per_min": 180.0 - offset,
            },
            "linguistic": {
                "idea_density": 0.42 - (offset / 1000),
                "semantic_coherence": 0.76 - (offset / 1000),
            },
            "mouse": {
                "movement_speed_mean": 420.0,
                "path_efficiency": 0.74,
            },
            "usage": {
                "active_minutes": 96.0 if usable else 2.0,
                "session_count": 4.0 if usable else 1.0,
            },
        },
        quality={"usable_day": usable, "session_count": 4 if usable else 1, "source": "test"},
    )


@pytest.mark.detection
def test_detector_builds_personal_baseline_after_minimum_usable_days() -> None:
    detector = DriftDetector()
    start = date(2026, 7, 1)
    history = [
        StoredDailyFeatureVector(**_payload(start + timedelta(days=i)).model_dump())
        for i in range(13)
    ]

    result, baseline = detector.evaluate(
        payload=_payload(start + timedelta(days=13)),
        history=history,
        baseline=None,
    )

    assert baseline is not None
    assert baseline.usable_days == 14
    assert result.alert_tier == "tier_0"
    assert "baseline is ready" in result.plain_language_summary


@pytest.mark.detection
def test_detector_escalates_sustained_multi_signal_drift_to_tier_2() -> None:
    detector = DriftDetector()
    start = date(2026, 7, 1)
    history = [
        StoredDailyFeatureVector(**_payload(start + timedelta(days=i)).model_dump())
        for i in range(14)
    ]
    _, baseline = detector.evaluate(
        payload=_payload(start + timedelta(days=14)),
        history=history,
        baseline=None,
    )
    assert baseline is not None

    result = None
    for index in range(15, 20):
        result, baseline = detector.evaluate(
            payload=_payload(start + timedelta(days=index), shifted=True),
            history=history,
            baseline=baseline,
        )

    assert result is not None
    assert result.alert_tier == "tier_2"
    assert "keystroke" in result.drifting_feature_groups
    assert "linguistic" in result.drifting_feature_groups


@pytest.mark.detection
def test_detector_treats_low_usage_as_missing_data_not_shift() -> None:
    detector = DriftDetector()
    payload = _payload(date(2026, 7, 1), usable=False)

    result, baseline = detector.evaluate(payload=payload, history=[], baseline=None)

    assert baseline is None
    assert result.alert_tier == "tier_0"
    assert result.recovered_confound is True
    assert result.drifting_feature_groups == []
