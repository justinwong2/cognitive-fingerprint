"""Unit tests for the shared dashboard model builder (M4 slice 5.1).

``build_dashboard_model`` replays drift-detector-v2 (the shipped detector) over
one user's day stream and produces the shared JSON contract that backs the
desktop dashboard, the caregiver page, and self-status.
"""

from __future__ import annotations

import pytest

from app.dashboard.model import build_dashboard_model
from app.detection.config import DetectionConfig
from app.notifications.renderer import BANNED_WORDS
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
        user_id="usr_dashboard_test",
        device_id="dev_dashboard_test",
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


def _stable_day(date: str, wobble: float = 0.0) -> DailyFeatureVectorRequest:
    return _build_day(
        date=date,
        flight_time=100.0 + wobble,
        typing_speed=180.0 - wobble,
        movement_speed=500.0 + 2.0 * wobble,
        active_minutes=120.0 + wobble,
    )


def _stable_stream(count: int) -> list[DailyFeatureVectorRequest]:
    wobbles = [0.0, 2.0, -1.0, 1.0, -2.0, 0.5, -0.5, 1.5]
    return [
        _stable_day(f"2026-01-{index + 1:02d}", wobbles[index % len(wobbles)])
        for index in range(count)
    ]


@pytest.mark.detection
@pytest.mark.unit
def test_stable_history_reports_tier0_and_no_drifting_groups(
    detection_config: DetectionConfig,
) -> None:
    computation = build_dashboard_model(_stable_stream(7), detection_config)
    model = computation.model

    assert model.user_id == "usr_dashboard_test"
    assert model.calibrating is False
    assert model.usable_day_count == 7
    assert model.baseline_usable_days == 3
    assert model.tier == "tier_0"
    assert model.status is not None
    assert model.status.headline == "Things look steady."
    assert all(group.drifting is False for group in model.groups)
    assert model.monthly_trend_proxy.label == "Monthly trend proxy"
    assert model.monthly_trend_proxy.scored_day_count > 0
    assert model.monthly_trend_proxy.proxy_z is not None
    assert [group.key for group in model.monthly_trend_proxy.groups] == ["keystroke", "mouse"]
    assert "Routine shape" in model.monthly_trend_proxy.usage_note
    # Not shared until the route resolves the real disclosure state.
    assert model.caregiver_disclosure.shared is False
    assert model.caregiver_disclosure.display_name is None


@pytest.mark.detection
@pytest.mark.unit
def test_groups_use_plain_language_labels_with_excluded_groups_last(
    detection_config: DetectionConfig,
) -> None:
    model = build_dashboard_model(_stable_stream(7), detection_config).model

    assert [(group.key, group.label) for group in model.groups] == [
        ("keystroke", "Typing rhythm"),
        ("mouse", "Mouse steadiness"),
        ("usage", "Routine shape"),
    ]


@pytest.mark.detection
@pytest.mark.unit
def test_drift_history_reports_tier2_with_drifting_groups(
    detection_config: DetectionConfig,
) -> None:
    days = [
        *_stable_stream(4),
        # Motor metrics degrade while usage stays flat: domain-structured drift.
        _build_day(
            date="2026-01-05",
            flight_time=130.0,
            typing_speed=150.0,
            movement_speed=450.0,
            active_minutes=120.0,
        ),
        _build_day(
            date="2026-01-06",
            flight_time=131.0,
            typing_speed=149.0,
            movement_speed=449.0,
            active_minutes=121.0,
        ),
    ]

    model = build_dashboard_model(days, _loose_config(detection_config)).model

    assert model.tier == "tier_2"
    drifting = {group.key: group.drifting for group in model.groups}
    assert drifting["keystroke"] is True
    assert drifting["mouse"] is True
    assert model.status is not None
    assert model.status.headline == "A sustained change across a few signals."


@pytest.mark.detection
@pytest.mark.unit
def test_short_history_is_calibrating_with_no_tier(detection_config: DetectionConfig) -> None:
    model = build_dashboard_model(_stable_stream(2), detection_config).model

    assert model.calibrating is True
    assert model.usable_day_count == 2
    assert model.baseline_usable_days == 3
    assert model.tier is None
    assert model.status is None
    assert all(group.drifting is False for group in model.groups)
    assert all(point.composite_z is None for point in model.overall_steadiness)
    assert model.monthly_trend_proxy.proxy_z is None
    assert model.monthly_trend_proxy.scored_day_count == 0


@pytest.mark.detection
@pytest.mark.unit
def test_overall_steadiness_masks_unscored_days(detection_config: DetectionConfig) -> None:
    days = _stable_stream(6)
    # A thin day after scoring has started carries no evidence: null, not 0.0.
    days.append(
        _build_day(
            date="2026-01-07",
            flight_time=100.0,
            typing_speed=180.0,
            movement_speed=500.0,
            active_minutes=120.0,
            usable=False,
        )
    )
    days.append(_stable_day("2026-01-08", 1.0))

    model = build_dashboard_model(days, detection_config).model

    points = model.overall_steadiness
    assert [point.date.isoformat() for point in points] == [day.date.isoformat() for day in days]
    # 3 baseline days + 1 whitener-seed day are unscored.
    assert [point.composite_z for point in points[:4]] == [None, None, None, None]
    assert all(isinstance(point.composite_z, float) for point in points[4:6])
    assert points[6].composite_z is None  # thin day
    assert isinstance(points[7].composite_z, float)
    assert all(point.tier == 0 for point in points)


@pytest.mark.detection
@pytest.mark.unit
def test_status_copy_avoids_banned_clinical_words(detection_config: DetectionConfig) -> None:
    days = [
        *_stable_stream(4),
        _build_day(
            date="2026-01-05",
            flight_time=130.0,
            typing_speed=150.0,
            movement_speed=450.0,
            active_minutes=120.0,
        ),
    ]
    for config in (detection_config, _loose_config(detection_config)):
        model = build_dashboard_model(days, config).model
        if model.status is None:
            continue
        copy = f"{model.status.headline} {model.status.detail}".lower()
        assert not any(word in copy for word in BANNED_WORDS)


@pytest.mark.detection
@pytest.mark.unit
def test_empty_history_is_rejected(detection_config: DetectionConfig) -> None:
    with pytest.raises(ValueError):
        build_dashboard_model([], detection_config)


@pytest.mark.detection
@pytest.mark.unit
def test_day_missing_configured_metrics_is_treated_as_thin(
    detection_config: DetectionConfig,
) -> None:
    """A real captured day can lag the detection config (e.g. no
    semantic-coherence yet); it must show as a gap, never crash the replay."""

    days = _stable_stream(6)
    incomplete = _stable_day("2026-01-07").model_copy(
        update={
            "feature_groups": {
                "keystroke": {"flight_time_median_ms": 100.0},  # other metrics missing
                "mouse": {"movement_speed_mean": 500.0, "pause_count": 20.0},
                "usage": {"active_minutes": 120.0, "session_count": 4.0},
            }
        }
    )
    days.append(incomplete)
    days.append(_stable_day("2026-01-08", 1.0))

    model = build_dashboard_model(days, detection_config).model

    assert model.calibrating is False
    # The incomplete day is not usable evidence and not a calibration day.
    assert model.usable_day_count == 7
    points = model.overall_steadiness
    assert points[6].composite_z is None
    assert points[6].tier == 0
    assert isinstance(points[7].composite_z, float)
