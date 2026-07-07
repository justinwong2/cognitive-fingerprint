"""Behavioral tests for drift-detector-v2 (whitened, direction-corrected, winsorized).

v2 timing note: after the baseline freezes, the FIRST usable day only seeds the
whitener (no predecessor to whiten against), so scoring starts one usable day
later than v1.
"""

import numpy as np
import pytest

from app.detection.config import DetectionConfig
from app.detection.detector_v2 import (
    MAX_AR_COEFFICIENT,
    WINSOR_LIMIT_Z,
    DriftDetectorV2,
    _chi_square_lower_quantile,
    _regularized_reference_sd,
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

    # Usage stays at baseline: drift is domain-structured (usage is the
    # drift-blind common-mode reference channel since iteration 6).
    first = detector.observe_day(
        _build_day(
            date="2026-01-05",
            flight_time=130.0,
            typing_speed=150.0,
            movement_speed=450.0,
            active_minutes=120.0,
        )
    )
    second = detector.observe_day(
        _build_day(
            date="2026-01-06",
            flight_time=131.0,
            typing_speed=149.0,
            movement_speed=449.0,
            active_minutes=121.0,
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
def test_chi_square_lower_quantile_matches_reference_tables() -> None:
    # chi-square 10th-percentile table values (v2.1 reference-SD bound tail).
    assert _chi_square_lower_quantile(20) == pytest.approx(12.443, rel=0.01)
    assert _chi_square_lower_quantile(40) == pytest.approx(29.051, rel=0.01)


@pytest.mark.detection
@pytest.mark.unit
def test_regularized_reference_sd_is_upper_confidence_bound() -> None:
    rng = np.random.default_rng(7)
    series = rng.normal(0.0, 1.0, size=41)

    regularized = _regularized_reference_sd(series, sd_floor=0.001)

    sample_sd = float(series.std(ddof=1))
    expected = sample_sd * float(np.sqrt(40.0 / 29.051))
    assert regularized == pytest.approx(expected, rel=0.01)
    # Strictly inflated relative to both the naive estimators v2.0 used.
    assert regularized > sample_sd
    assert regularized > float(series.std(ddof=0))


@pytest.mark.detection
@pytest.mark.unit
def test_regularized_reference_sd_respects_floor_and_degenerate_input() -> None:
    assert _regularized_reference_sd(np.zeros(10), sd_floor=0.05) == 0.05
    assert _regularized_reference_sd(np.asarray([1.0]), sd_floor=0.05) == 0.05


@pytest.mark.detection
@pytest.mark.unit
def test_v2_baseline_reference_sds_are_regularized(detection_config: DetectionConfig) -> None:
    detector = DriftDetectorV2(detection_config)
    for day in _baseline_days():
        detector.observe_day(day)

    baseline = detector._baseline  # noqa: SLF001
    assert baseline is not None
    # 3 baseline days -> 2 reference samples -> df=1: the upper-bound factor is
    # large, so every pooled reference SD must sit well above the naive
    # 2-sample estimate (or at the floor, never between).
    for mean_sd in [
        (baseline.composite_reference_mean, baseline.composite_reference_sd),
        *baseline.group_reference.values(),
    ]:
        _, reference_sd = mean_sd
        assert reference_sd >= detection_config.baseline.sd_floor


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


# --- v2 iteration 6: common-mode rejection against the multisignal-excluded
# --- group (usage is global-only and drift-blind, so it is a clean reference
# --- for the shared "energy" latent that would otherwise pump domain CUSUMs).

_COMMON_PATTERN = [
    1.2,
    -0.8,
    0.5,
    -1.5,
    0.9,
    -0.3,
    1.8,
    -1.1,
    0.2,
    -0.6,
    1.4,
    -1.7,
    0.7,
    -0.2,
    1.0,
    -1.3,
    0.4,
    -0.9,
    1.6,
    -0.5,
]


def _common_mode_config(detection_config: DetectionConfig) -> DetectionConfig:
    return detection_config.model_copy(
        update={
            "baseline": detection_config.baseline.model_copy(
                update={"baseline_usable_days": len(_COMMON_PATTERN)}
            ),
            "cusum": detection_config.cusum.model_copy(
                update={"allowance_k": 0.5, "h_feature": 3.0, "h_composite": 2.0}
            ),
            "tiers": detection_config.tiers.model_copy(
                update={
                    "group_alarm_min_metrics": 1,
                    "tier1_sustain_days": 1,
                    "tier2_min_groups": 2,
                    "tier2_sustain_days": 1,
                }
            ),
        }
    )


def _idio(metric_index: int, day_index: int) -> float:
    return ((3 * day_index + 7 * metric_index) % 5 - 2) * 0.2


def _correlated_day(date: str, common: float, day_index: int) -> DailyFeatureVectorRequest:
    # All four metrics move together in their "worse" direction with `common`.
    return _build_day(
        date=date,
        flight_time=100.0 + 5.0 * common + _idio(0, day_index),
        typing_speed=180.0 - 5.0 * common + _idio(1, day_index),
        movement_speed=500.0 - 10.0 * common + _idio(2, day_index),
        active_minutes=120.0 - 10.0 * common + _idio(3, day_index),
    )


def _run_common_mode_baseline(detector: DriftDetectorV2) -> None:
    for index, common in enumerate(_COMMON_PATTERN):
        detector.observe_day(_correlated_day(f"2026-01-{index + 1:02d}", common, index))
    # Seed the whitener with one neutral post-freeze day.
    detector.observe_day(_correlated_day("2026-01-21", 0.0, len(_COMMON_PATTERN)))


@pytest.mark.detection
@pytest.mark.unit
def test_v2_estimates_common_mode_beta_from_baseline(
    detection_config: DetectionConfig,
) -> None:
    detector = DriftDetectorV2(_common_mode_config(detection_config))
    _run_common_mode_baseline(detector)

    baseline = detector._baseline  # noqa: SLF001
    assert baseline is not None
    # Domain pools track the usage pool nearly one-for-one in this data.
    assert baseline.common_mode_betas["keystroke"] == pytest.approx(1.0, abs=0.25)
    assert baseline.common_mode_betas["mouse"] == pytest.approx(1.0, abs=0.25)
    # The reference group itself is never regressed on itself.
    assert baseline.common_mode_betas["usage"] == 0.0
    # Iteration 7: the composite (eligible metrics only) is rejected too.
    assert baseline.composite_beta == pytest.approx(1.0, abs=0.25)


@pytest.mark.detection
@pytest.mark.unit
def test_v2_common_mode_shift_does_not_alarm_domain_groups(
    detection_config: DetectionConfig,
) -> None:
    detector = DriftDetectorV2(_common_mode_config(detection_config))
    _run_common_mode_baseline(detector)

    last = None
    for offset in range(5):
        last = detector.observe_day(_correlated_day(f"2026-01-{22 + offset:02d}", 3.0, offset))

    assert last is not None
    # The shared dip hits every group including usage, so the rejected domain
    # AND composite evidence stay flat: not even Tier 1, and no drifting
    # domain groups (a low-energy stretch must never look like decline).
    assert last.tier == Tier.TIER_0
    assert not last.feature_group_drift_status["keystroke"]
    assert not last.feature_group_drift_status["mouse"]


@pytest.mark.detection
@pytest.mark.unit
def test_v2_domain_only_shift_still_alarms_after_rejection(
    detection_config: DetectionConfig,
) -> None:
    detector = DriftDetectorV2(_common_mode_config(detection_config))
    _run_common_mode_baseline(detector)

    tiers = []
    for offset in range(5):
        # Motor metrics degrade; usage stays at its baseline mean.
        tiers.append(
            detector.observe_day(
                _build_day(
                    date=f"2026-01-{22 + offset:02d}",
                    flight_time=115.0,
                    typing_speed=165.0,
                    movement_speed=470.0,
                    active_minutes=120.0,
                )
            ).tier
        )

    assert Tier.TIER_2 in tiers
