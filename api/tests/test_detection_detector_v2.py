"""Behavioral tests for drift-detector-v2 (whitened, direction-corrected, winsorized).

v2 timing note: after the baseline freezes, the FIRST usable day only seeds the
whitener (no predecessor to whiten against), so scoring starts one usable day
later than v1.
"""

import pytest

from app.detection.config import DetectionConfig
from app.detection.detector_v2 import (
    MAX_AR_COEFFICIENT,
    WINSOR_LIMIT_Z,
    DriftDetectorV2,
)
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
        user_id="usr_detector_v2_test",
        device_id="dev_detector_v2_test",
        date=date,
        schema_version="2026-07-07",
        feature_groups={
            "keystroke": {
                "flight_time_median_ms": flight_time,
                "typing_speed_keys_per_min": typing_speed,
            },
            "mouse": {"movement_speed_mean": movement_speed, "pause_count": 20.0},
            "usage": {"active_minutes": active_minutes, "session_count": 4.0},
        },
        quality={
            "usable_day": usable,
            "session_count": 3 if usable else 0,
            "source": "synthetic_eval",
        },
    )


def _loose_config(config: DetectionConfig) -> DetectionConfig:
    return config.model_copy(
        update={
            "cusum": config.cusum.model_copy(
                update={"allowance_k": 0.0, "h_feature": 0.1, "h_composite": 0.1}
            ),
            "tiers": config.tiers.model_copy(
                update={
                    "group_alarm_min_metrics": 1,
                    "tier1_sustain_days": 1,
                    "tier2_min_groups": 2,
                    "tier2_sustain_days": 1,
                }
            ),
        }
    )


def _baseline_days() -> list[DailyFeatureVectorRequest]:
    return [
        _build_day(
            date="2026-01-01",
            flight_time=100.0,
            typing_speed=180.0,
            movement_speed=500.0,
            active_minutes=120.0,
        ),
        _build_day(
            date="2026-01-02",
            flight_time=102.0,
            typing_speed=178.0,
            movement_speed=503.0,
            active_minutes=122.0,
        ),
        _build_day(
            date="2026-01-03",
            flight_time=99.0,
            typing_speed=181.0,
            movement_speed=498.0,
            active_minutes=119.0,
        ),
    ]


def _seed_day() -> DailyFeatureVectorRequest:
    # First post-freeze day: initializes the whitener, never scores.
    return _build_day(
        date="2026-01-04",
        flight_time=101.0,
        typing_speed=179.0,
        movement_speed=501.0,
        active_minutes=121.0,
    )


@pytest.mark.detection
@pytest.mark.unit
def test_v2_satisfies_protocol(detection_config: DetectionConfig) -> None:
    detector = DriftDetectorV2(detection_config)

    assert isinstance(detector, Detector)
    assert detector.name == "drift-detector-v2"


@pytest.mark.detection
@pytest.mark.unit
def test_v2_stays_tier_zero_through_baseline_and_whitener_seed(
    detection_config: DetectionConfig,
) -> None:
    detector = DriftDetectorV2(_loose_config(detection_config))

    for day in [*_baseline_days(), _seed_day()]:
        assert detector.observe_day(day).tier == Tier.TIER_0


@pytest.mark.detection
@pytest.mark.unit
def test_v2_detects_sustained_multi_group_shift(detection_config: DetectionConfig) -> None:
    detector = DriftDetectorV2(_loose_config(detection_config))
    for day in [*_baseline_days(), _seed_day()]:
        detector.observe_day(day)

    first = detector.observe_day(
        _build_day(
            date="2026-01-05",
            flight_time=130.0,
            typing_speed=150.0,
            movement_speed=450.0,
            active_minutes=90.0,
        )
    )
    second = detector.observe_day(
        _build_day(
            date="2026-01-06",
            flight_time=131.0,
            typing_speed=149.0,
            movement_speed=449.0,
            active_minutes=89.0,
        )
    )

    assert first.tier == Tier.TIER_1
    assert second.tier == Tier.TIER_2
    assert second.feature_group_drift_status["keystroke"]
    assert second.feature_group_drift_status["mouse"]
    assert second.open_episode is not None


@pytest.mark.detection
@pytest.mark.unit
def test_v2_winsorizes_single_outlier_days(detection_config: DetectionConfig) -> None:
    detector = DriftDetectorV2(_loose_config(detection_config))
    for day in [*_baseline_days(), _seed_day()]:
        detector.observe_day(day)

    absurd = detector.observe_day(
        _build_day(
            date="2026-01-05",
            flight_time=10_000.0,
            typing_speed=1.0,
            movement_speed=1.0,
            active_minutes=0.0,
        )
    )

    # One clipped day can contribute at most WINSOR_LIMIT_Z per feature CUSUM.
    levels = absurd.per_feature_cusum_levels
    assert all(level <= WINSOR_LIMIT_Z + 1e-9 for level in levels.values())
    assert any(level > 0.0 for level in levels.values())


@pytest.mark.detection
@pytest.mark.unit
def test_v2_thin_days_do_not_feed_cusums(detection_config: DetectionConfig) -> None:
    detector = DriftDetectorV2(_loose_config(detection_config))
    for day in [*_baseline_days(), _seed_day()]:
        detector.observe_day(day)

    shifted = detector.observe_day(
        _build_day(
            date="2026-01-05",
            flight_time=130.0,
            typing_speed=150.0,
            movement_speed=450.0,
            active_minutes=90.0,
        )
    )
    levels_after_shift = dict(shifted.per_feature_cusum_levels)

    thin = detector.observe_day(
        _build_day(
            date="2026-01-06",
            flight_time=500.0,
            typing_speed=10.0,
            movement_speed=10.0,
            active_minutes=0.0,
            usable=False,
        )
    )

    assert thin.per_feature_cusum_levels == levels_after_shift


@pytest.mark.detection
@pytest.mark.unit
def test_v2_fits_clamped_ar_coefficients_from_baseline(
    detection_config: DetectionConfig,
) -> None:
    detector = DriftDetectorV2(detection_config)
    for day in _baseline_days():
        detector.observe_day(day)

    baseline = detector._baseline  # noqa: SLF001
    assert baseline is not None
    assert all(0.0 <= phi <= MAX_AR_COEFFICIENT for phi in baseline.ar_coefficients)
    assert all(scale > 0.0 for scale in baseline.innovation_scales)
    assert baseline.composite_reference_sd > 0.0
