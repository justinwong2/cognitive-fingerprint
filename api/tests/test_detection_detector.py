import pytest

from app.detection.config import DetectionConfig, Direction
from app.detection.cusum import CusumAccumulator
from app.detection.detector import DriftDetector
from app.detection.types import DetectionResult, Detector, Tier
from app.routes.daily_features import DailyFeatureVectorRequest


def _build_day(
    *,
    date: str,
    flight_time: float,
    typing_speed: float,
    movement_speed: float,
    active_minutes: float,
    mouse_pause_count: float = 20.0,
    usage_session_count: float = 4.0,
    usable: bool = True,
    include_unknown_group: bool = False,
) -> DailyFeatureVectorRequest:
    feature_groups = {
        "keystroke": {
            "flight_time_median_ms": flight_time,
            "typing_speed_keys_per_min": typing_speed,
        },
        "mouse": {
            "movement_speed_mean": movement_speed,
            "pause_count": mouse_pause_count,
        },
        "usage": {
            "active_minutes": active_minutes,
            "session_count": usage_session_count,
        },
    }
    if include_unknown_group:
        feature_groups["future_linguistic"] = {"clarity_delta": 0.0}

    return DailyFeatureVectorRequest(
        user_id="usr_detector_test",
        device_id="dev_detector_test",
        date=date,
        schema_version="2026-07-04",
        feature_groups=feature_groups,
        quality={
            "usable_day": usable,
            "session_count": 3 if usable else 0,
            "source": "synthetic_eval",
        },
    )


def _with_cusum(
    config: DetectionConfig,
    *,
    allowance_k: float | None = None,
    h_feature: float | None = None,
    h_composite: float | None = None,
    group_alarm_min_metrics: int | None = None,
    tier1_sustain_days: int | None = None,
    tier2_min_groups: int | None = None,
    tier2_sustain_days: int | None = None,
) -> DetectionConfig:
    cusum_updates: dict[str, float] = {}
    if allowance_k is not None:
        cusum_updates["allowance_k"] = allowance_k
    if h_feature is not None:
        cusum_updates["h_feature"] = h_feature
    if h_composite is not None:
        cusum_updates["h_composite"] = h_composite

    tier_updates: dict[str, int] = {}
    if group_alarm_min_metrics is not None:
        tier_updates["group_alarm_min_metrics"] = group_alarm_min_metrics
    if tier1_sustain_days is not None:
        tier_updates["tier1_sustain_days"] = tier1_sustain_days
    if tier2_min_groups is not None:
        tier_updates["tier2_min_groups"] = tier2_min_groups
    if tier2_sustain_days is not None:
        tier_updates["tier2_sustain_days"] = tier2_sustain_days

    return config.model_copy(
        update={
            "cusum": config.cusum.model_copy(update=cusum_updates),
            "tiers": config.tiers.model_copy(update=tier_updates),
        }
    )


@pytest.mark.detection
@pytest.mark.unit
def test_drift_detector_satisfies_protocol(detection_config: DetectionConfig) -> None:
    detector = DriftDetector(detection_config)

    assert isinstance(detector, Detector)
    assert detector.name == "drift-detector-v1"


@pytest.mark.detection
@pytest.mark.unit
def test_drift_detector_waits_for_tier_one_sustain_days(
    detection_config: DetectionConfig,
) -> None:
    detector = DriftDetector(
        _with_cusum(
            detection_config,
            h_composite=0.1,
            tier1_sustain_days=2,
        )
    )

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
    assert shifted_states[-1].tier == Tier.TIER_1
    assert all(state.tier != Tier.TIER_2 for state in shifted_states)
    assert shifted_states[-1].composite_z > 0.0


@pytest.mark.detection
@pytest.mark.unit
def test_drift_detector_reuses_cusum_accumulator_for_features_and_composite(
    detection_config: DetectionConfig,
) -> None:
    detector = DriftDetector(detection_config)

    assert isinstance(detector._composite_cusum, CusumAccumulator)  # noqa: SLF001
    assert set(detector._feature_cusums) == {metric.key for metric in detection_config.metrics}  # noqa: SLF001
    assert all(
        isinstance(accumulator, CusumAccumulator)
        for accumulator in detector._feature_cusums.values()  # noqa: SLF001
    )


@pytest.mark.detection
@pytest.mark.unit
def test_drift_detector_uses_two_sided_cusum_for_ambiguous_direction(
    detection_config: DetectionConfig,
) -> None:
    metrics = [
        metric.model_copy(update={"direction": Direction.BOTH})
        if metric.key == "keystroke.flight_time_median_ms"
        else metric
        for metric in detection_config.metrics
    ]
    config = detection_config.model_copy(update={"metrics": metrics})

    detector = DriftDetector(config)

    assert detector._feature_cusums["keystroke.flight_time_median_ms"].two_sided  # noqa: SLF001
    assert not detector._feature_cusums["keystroke.typing_speed_keys_per_min"].two_sided  # noqa: SLF001


@pytest.mark.detection
@pytest.mark.unit
def test_drift_detector_treats_non_usable_days_as_missing(
    detection_config: DetectionConfig,
) -> None:
    detector = DriftDetector(_with_cusum(detection_config, h_composite=1_000.0))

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
def test_drift_detector_does_not_feed_cusum_on_thin_days(
    detection_config: DetectionConfig,
) -> None:
    detector = DriftDetector(_with_cusum(detection_config, h_feature=10.0, h_composite=10.0))

    for index, day in enumerate(
        [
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
        ],
        start=1,
    ):
        assert detector.observe_day(day).tier == Tier.TIER_0, index

    shifted = detector.observe_day(
        _build_day(
            date="2026-01-04",
            flight_time=120.0,
            typing_speed=155.0,
            movement_speed=465.0,
            active_minutes=90.0,
        )
    )
    levels_after_shift = dict(shifted.per_feature_cusum_levels)
    assert any(level > 0.0 for level in levels_after_shift.values())

    thin = detector.observe_day(
        _build_day(
            date="2026-01-05",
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
def test_drift_detector_stays_tier_zero_until_usable_baseline_freezes(
    detection_config: DetectionConfig,
) -> None:
    detector = DriftDetector(_with_cusum(detection_config, h_composite=1_000.0))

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


@pytest.mark.detection
@pytest.mark.unit
def test_drift_detector_enriches_results_with_groups_cusums_and_episode(
    detection_config: DetectionConfig,
) -> None:
    detector = DriftDetector(
        _with_cusum(
            detection_config,
            allowance_k=0.0,
            h_feature=0.1,
            h_composite=0.1,
            group_alarm_min_metrics=1,
            tier1_sustain_days=1,
            tier2_min_groups=2,
            tier2_sustain_days=1,
        )
    )

    for index, day in enumerate(
        [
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
        ],
        start=1,
    ):
        assert detector.observe_day(day).tier == Tier.TIER_0, index

    first_shift = detector.observe_day(
        _build_day(
            date="2026-01-04",
            flight_time=130.0,
            typing_speed=145.0,
            movement_speed=450.0,
            active_minutes=85.0,
        )
    )
    second_shift = detector.observe_day(
        _build_day(
            date="2026-01-05",
            flight_time=131.0,
            typing_speed=144.0,
            movement_speed=449.0,
            active_minutes=84.0,
        )
    )

    assert isinstance(second_shift, DetectionResult)
    assert first_shift.tier == Tier.TIER_1
    assert second_shift.tier == Tier.TIER_2
    assert second_shift.feature_group_drift_status["keystroke"]
    assert second_shift.feature_group_drift_status["mouse"]
    assert second_shift.per_feature_cusum_levels["keystroke.flight_time_median_ms"] > 0.0
    assert second_shift.open_episode is not None
    assert second_shift.open_episode.episode_id == second_shift.open_episode_id
    assert second_shift.open_episode.max_tier == Tier.TIER_2


@pytest.mark.detection
@pytest.mark.unit
def test_drift_detector_ignores_unknown_groups_but_rejects_missing_known_metrics(
    detection_config: DetectionConfig,
) -> None:
    detector = DriftDetector(detection_config)

    detector.observe_day(
        _build_day(
            date="2026-01-01",
            flight_time=100.0,
            typing_speed=180.0,
            movement_speed=500.0,
            active_minutes=120.0,
            include_unknown_group=True,
        )
    )

    missing_known_metric = _build_day(
        date="2026-01-02",
        flight_time=101.0,
        typing_speed=179.0,
        movement_speed=501.0,
        active_minutes=121.0,
    )
    del missing_known_metric.feature_groups["keystroke"]["typing_speed_keys_per_min"]

    with pytest.raises(ValueError, match="missing configured metric"):
        detector.observe_day(missing_known_metric)
