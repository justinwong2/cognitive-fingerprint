import pytest

from app.detection.config import DetectionConfig
from app.detection.detector import DriftDetector
from app.detection.types import Detector, Tier
from app.routes.daily_features import DailyFeatureVectorRequest


def _build_day(
    *,
    date: str,
    flight_time: float,
    typing_speed: float,
    movement_speed: float,
    active_minutes: float,
    usable: bool = True,
) -> DailyFeatureVectorRequest:
    return DailyFeatureVectorRequest(
        user_id="usr_detector_test",
        device_id="dev_detector_test",
        date=date,
        schema_version="2026-07-04",
        feature_groups={
            "keystroke": {
                "flight_time_median_ms": flight_time,
                "typing_speed_keys_per_min": typing_speed,
            },
            "mouse": {
                "movement_speed_mean": movement_speed,
            },
            "usage": {
                "active_minutes": active_minutes,
            },
        },
        quality={
            "usable_day": usable,
            "session_count": 3 if usable else 0,
            "source": "synthetic_eval",
        },
    )


@pytest.mark.detection
@pytest.mark.unit
def test_drift_detector_satisfies_protocol(detection_config: DetectionConfig) -> None:
    detector = DriftDetector(detection_config)

    assert isinstance(detector, Detector)
    assert detector.name == "drift-detector-v1"


@pytest.mark.detection
@pytest.mark.unit
def test_minimal_drift_detector_freezes_baseline_then_maps_large_shift_to_tier_one(
    detection_config: DetectionConfig,
) -> None:
    detector = DriftDetector(detection_config)

    baseline = [
        _build_day(
            date="2026-01-01",
            flight_time=100.0,
            typing_speed=180.0,
            movement_speed=500.0,
            active_minutes=120.0,
        ),
        _build_day(
            date="2026-01-02",
            flight_time=101.0,
            typing_speed=179.0,
            movement_speed=501.0,
            active_minutes=121.0,
        ),
        _build_day(
            date="2026-01-03",
            flight_time=99.0,
            typing_speed=181.0,
            movement_speed=499.0,
            active_minutes=119.0,
        ),
    ]

    assert [detector.observe_day(day).tier for day in baseline] == [Tier.TIER_0] * 3

    shifted_days = [
        _build_day(
            date="2026-01-04",
            flight_time=120.0,
            typing_speed=155.0,
            movement_speed=465.0,
            active_minutes=90.0,
        ),
        _build_day(
            date="2026-01-05",
            flight_time=121.0,
            typing_speed=154.0,
            movement_speed=464.0,
            active_minutes=89.0,
        ),
    ]

    shifted_states = [detector.observe_day(day) for day in shifted_days]
    assert shifted_states[0].tier == Tier.TIER_0
    assert shifted_states[1].tier == Tier.TIER_1
    assert shifted_states[1].composite_z > detection_config.cusum.h_composite


@pytest.mark.detection
@pytest.mark.unit
def test_drift_detector_treats_non_usable_days_as_missing(
    detection_config: DetectionConfig,
) -> None:
    detector = DriftDetector(detection_config)

    assert (
        detector.observe_day(
            _build_day(
                date="2026-01-01",
                flight_time=500.0,
                typing_speed=10.0,
                movement_speed=10.0,
                active_minutes=0.0,
                usable=False,
            )
        ).tier
        == Tier.TIER_0
    )

    usable_baseline = [
        _build_day(
            date="2026-01-02",
            flight_time=100.0,
            typing_speed=180.0,
            movement_speed=500.0,
            active_minutes=120.0,
        ),
        _build_day(
            date="2026-01-03",
            flight_time=101.0,
            typing_speed=179.0,
            movement_speed=501.0,
            active_minutes=121.0,
        ),
        _build_day(
            date="2026-01-04",
            flight_time=99.0,
            typing_speed=181.0,
            movement_speed=499.0,
            active_minutes=119.0,
        ),
    ]

    assert [detector.observe_day(day).tier for day in usable_baseline] == [Tier.TIER_0] * 3
    assert (
        detector.observe_day(
            _build_day(
                date="2026-01-05",
                flight_time=121.0,
                typing_speed=154.0,
                movement_speed=464.0,
                active_minutes=89.0,
            )
        ).tier
        == Tier.TIER_0
    )


@pytest.mark.detection
@pytest.mark.unit
def test_drift_detector_stays_tier_zero_until_usable_baseline_freezes(
    detection_config: DetectionConfig,
) -> None:
    detector = DriftDetector(detection_config)

    first_two_usable_days = [
        _build_day(
            date="2026-01-01",
            flight_time=100.0,
            typing_speed=180.0,
            movement_speed=500.0,
            active_minutes=120.0,
        ),
        _build_day(
            date="2026-01-02",
            flight_time=101.0,
            typing_speed=179.0,
            movement_speed=501.0,
            active_minutes=121.0,
        ),
    ]
    assert [detector.observe_day(day).tier for day in first_two_usable_days] == [
        Tier.TIER_0,
        Tier.TIER_0,
    ]

    thin_shifted_days = [
        _build_day(
            date=f"2026-01-{day:02d}",
            flight_time=500.0,
            typing_speed=10.0,
            movement_speed=10.0,
            active_minutes=0.0,
            usable=False,
        )
        for day in range(3, 8)
    ]

    assert [detector.observe_day(day).tier for day in thin_shifted_days] == [
        Tier.TIER_0,
        Tier.TIER_0,
        Tier.TIER_0,
        Tier.TIER_0,
        Tier.TIER_0,
    ]
