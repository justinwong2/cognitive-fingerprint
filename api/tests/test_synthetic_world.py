import numpy as np
import pytest

from app.routes.daily_features import DailyFeatureVectorRequest
from app.synthetic.config import load_config
from app.synthetic.world import COHORT_START_DATE, ConfoundKind, generate_cohorts


@pytest.fixture
def config():
    return load_config()


@pytest.mark.synthetic
@pytest.mark.unit
def test_cohort_sizes_match_config(config) -> None:
    cohorts = generate_cohorts(config)

    assert len(cohorts.stable) == config.cohort.stable_users
    assert len(cohorts.drift) == config.cohort.drift_users
    assert len(cohorts.confound) == config.cohort.confound_users
    assert len(cohorts.all_users) == (
        config.cohort.stable_users + config.cohort.drift_users + config.cohort.confound_users
    )


@pytest.mark.synthetic
@pytest.mark.unit
def test_every_generated_day_is_a_valid_request_model(config) -> None:
    cohorts = generate_cohorts(config)

    for user in cohorts.all_users:
        # Slice 2 emits no vector for absent calendar days.
        assert len(user.days) <= config.cohort.duration_days
        for day in user.days:
            # Generated days ARE the real ingestion model, and re-validate through
            # it (schema compatibility is a property from day one, not a retrofit).
            assert isinstance(day, DailyFeatureVectorRequest)
            revalidated = DailyFeatureVectorRequest.model_validate(day.model_dump(mode="python"))
            assert revalidated.user_id == day.user_id
            metric_count = sum(len(metrics) for metrics in day.feature_groups.values())
            assert metric_count == 18


@pytest.mark.synthetic
@pytest.mark.unit
def test_days_are_strictly_date_ascending(config) -> None:
    cohorts = generate_cohorts(config)

    for user in cohorts.all_users:
        dates = [day.date for day in user.days]
        assert dates == sorted(dates)
        assert len(set(dates)) == len(dates)


@pytest.mark.synthetic
@pytest.mark.unit
def test_same_seed_is_byte_identical_and_different_seed_differs(config) -> None:
    first = generate_cohorts(config)
    second = generate_cohorts(config)

    def snapshot(cohorts):
        return [
            {
                "user_id": user.user_id,
                "usage_rhythm": user.usage_rhythm,
                "days": [day.model_dump(mode="json") for day in user.days],
            }
            for user in cohorts.all_users
        ]

    assert snapshot(first) == snapshot(second)

    other = config.model_copy(update={"master_seed": config.master_seed + 1})
    assert snapshot(generate_cohorts(other)) != snapshot(first)


@pytest.mark.synthetic
@pytest.mark.unit
def test_drift_users_carry_onset_and_stable_users_do_not(config) -> None:
    cohorts = generate_cohorts(config)

    assert all(user.drift_onset_day is None for user in cohorts.stable)
    assert all(user.drift_onset_date is None for user in cohorts.stable)
    assert all(user.drift_magnitude_sigma is None for user in cohorts.stable)
    for user in cohorts.drift:
        assert user.drift_onset_day is not None
        assert config.drift.onset_start_day <= user.drift_onset_day <= config.drift.onset_end_day
        assert user.drift_onset_date == COHORT_START_DATE.fromordinal(
            COHORT_START_DATE.toordinal() + user.drift_onset_day
        )
        assert user.drift_magnitude_sigma == pytest.approx(config.drift.magnitude_sigma)


@pytest.mark.synthetic
@pytest.mark.unit
def test_unit_interval_metrics_stay_bounded(config) -> None:
    cohorts = generate_cohorts(config)

    for user in cohorts.all_users:
        for day in user.days:
            assert 0.0 <= day.feature_groups["mouse"]["path_efficiency"] <= 1.0
            assert 0.0 <= day.feature_groups["usage"]["routine_variability"] <= 1.0


def _dense_realism_config(config):
    return config.model_copy(
        update={
            "cohort": config.cohort.model_copy(
                update={
                    "stable_users": 1,
                    "drift_users": 0,
                    "confound_users": 0,
                    "duration_days": 240,
                }
            ),
            "presence": config.presence.model_copy(
                update={
                    "weekday_rhythm_probability": 0.0,
                    "daily_presence_probability": 1.0,
                    "random_absence_probability": 0.0,
                    "thin_day_probability": 0.0,
                }
            ),
            "outliers": config.outliers.model_copy(update={"probability": 0.0}),
        }
    )


def _series(user, group: str, metric: str) -> np.ndarray:
    return np.asarray(
        [float(day.feature_groups[group][metric]) for day in user.days if day.quality.usable_day],
        dtype=float,
    )


def _corr(left: np.ndarray, right: np.ndarray) -> float:
    return float(np.corrcoef(left, right)[0, 1])


@pytest.mark.synthetic
@pytest.mark.unit
def test_shared_hidden_state_creates_cross_metric_correlation(config) -> None:
    cohorts = generate_cohorts(_dense_realism_config(config))
    user = cohorts.stable[0]

    flight_time = _series(user, "keystroke", "flight_time_median_ms")
    pause_rate = _series(user, "keystroke", "pause_rate_per_100_keys")

    assert len(flight_time) == 240
    assert _corr(flight_time, pause_rate) > 0.25


@pytest.mark.synthetic
@pytest.mark.unit
def test_ar_state_makes_consecutive_days_more_similar_than_shuffled_days(config) -> None:
    cohorts = generate_cohorts(_dense_realism_config(config))
    user = cohorts.stable[0]
    flight_time = _series(user, "keystroke", "flight_time_median_ms")

    lag_one_corr = _corr(flight_time[:-1], flight_time[1:])
    shuffled = np.random.default_rng(123).permutation(flight_time)
    shuffled_corr = _corr(shuffled[:-1], shuffled[1:])

    assert lag_one_corr > 0.20
    assert lag_one_corr > shuffled_corr + 0.15


@pytest.mark.synthetic
@pytest.mark.unit
def test_presence_model_emits_absences_thin_days_and_weekday_rhythm(config) -> None:
    presence_config = config.model_copy(
        update={
            "cohort": config.cohort.model_copy(
                update={
                    "stable_users": 1,
                    "drift_users": 0,
                    "confound_users": 0,
                    "duration_days": 28,
                }
            ),
            "presence": config.presence.model_copy(
                update={
                    "weekday_rhythm_probability": 1.0,
                    "weekday_presence_probability": 1.0,
                    "weekend_presence_probability": 0.0,
                    "random_absence_probability": 0.0,
                    "thin_day_probability": 1.0,
                }
            ),
            "outliers": config.outliers.model_copy(update={"probability": 0.0}),
        }
    )

    user = generate_cohorts(presence_config).stable[0]

    assert user.usage_rhythm == "weekday"
    assert len(user.days) < presence_config.cohort.duration_days
    assert all(day.date.weekday() < 5 for day in user.days)
    assert all(not day.quality.usable_day for day in user.days)


@pytest.mark.synthetic
@pytest.mark.unit
def test_drift_ground_truth_ramps_irregularly_after_known_onset(config) -> None:
    drift_config = config.model_copy(
        update={
            "cohort": config.cohort.model_copy(
                update={
                    "stable_users": 0,
                    "drift_users": 1,
                    "confound_users": 0,
                    "duration_days": 130,
                }
            ),
            "drift": config.drift.model_copy(
                update={
                    "onset_start_day": 45,
                    "onset_end_day": 45,
                    "ramp_min_days": 42,
                    "ramp_max_days": 42,
                    "daily_jitter_sd": 0.40,
                }
            ),
            "presence": config.presence.model_copy(
                update={
                    "weekday_rhythm_probability": 0.0,
                    "daily_presence_probability": 1.0,
                    "random_absence_probability": 0.0,
                    "thin_day_probability": 0.0,
                }
            ),
            "outliers": config.outliers.model_copy(update={"probability": 0.0}),
        }
    )

    user = generate_cohorts(drift_config).drift[0]

    assert user.drift_onset_day == 45
    assert user.drift_onset_date == COHORT_START_DATE.fromordinal(
        COHORT_START_DATE.toordinal() + 45
    )
    assert user.drift_magnitude_sigma == pytest.approx(drift_config.drift.magnitude_sigma)

    ramp_days = [
        day
        for day in user.ground_truth
        if user.drift_onset_day <= day.day_index < user.drift_onset_day + user.drift_ramp_days
    ]
    drift_components = np.asarray([day.drift_component for day in ramp_days])
    increments = np.diff(drift_components)

    assert len(ramp_days) == 42
    assert drift_components[-1] == pytest.approx(drift_config.drift.magnitude_sigma)
    assert increments.std() > 0.005
    assert not np.allclose(increments, increments[0])


@pytest.mark.synthetic
@pytest.mark.unit
def test_drift_moves_multiple_correlated_features_by_different_amounts(config) -> None:
    drift_config = config.model_copy(
        update={
            "cohort": config.cohort.model_copy(
                update={
                    "stable_users": 0,
                    "drift_users": 1,
                    "confound_users": 0,
                    "duration_days": 150,
                }
            ),
            "drift": config.drift.model_copy(
                update={
                    "magnitude_sigma": 6.0,
                    "onset_start_day": 50,
                    "onset_end_day": 50,
                    "ramp_min_days": 30,
                    "ramp_max_days": 30,
                }
            ),
            "presence": config.presence.model_copy(
                update={
                    "weekday_rhythm_probability": 0.0,
                    "daily_presence_probability": 1.0,
                    "random_absence_probability": 0.0,
                    "thin_day_probability": 0.0,
                }
            ),
            "outliers": config.outliers.model_copy(update={"probability": 0.0}),
        }
    )
    user = generate_cohorts(drift_config).drift[0]

    pre = [day for day in user.days if day.date < user.drift_onset_date][-30:]
    post = [
        day
        for day in user.days
        if day.date
        >= COHORT_START_DATE.fromordinal(
            COHORT_START_DATE.toordinal() + user.drift_onset_day + user.drift_ramp_days + 10
        )
    ][:30]

    assert len(pre) == 30
    assert len(post) == 30

    deltas = {
        "flight": np.mean([d.feature_groups["keystroke"]["flight_time_median_ms"] for d in post])
        - np.mean([d.feature_groups["keystroke"]["flight_time_median_ms"] for d in pre]),
        "pause_rate": np.mean(
            [d.feature_groups["keystroke"]["pause_rate_per_100_keys"] for d in post]
        )
        - np.mean([d.feature_groups["keystroke"]["pause_rate_per_100_keys"] for d in pre]),
        "speed": np.mean([d.feature_groups["mouse"]["movement_speed_mean"] for d in post])
        - np.mean([d.feature_groups["mouse"]["movement_speed_mean"] for d in pre]),
    }

    assert deltas["flight"] > 20.0
    assert deltas["pause_rate"] > 1.0
    assert deltas["speed"] < -60.0
    assert len({round(abs(value), 1) for value in deltas.values()}) == len(deltas)

    flight = _series(user, "keystroke", "flight_time_median_ms")
    pause_rate = _series(user, "keystroke", "pause_rate_per_100_keys")
    assert _corr(flight[-80:], pause_rate[-80:]) > 0.25


@pytest.mark.synthetic
@pytest.mark.unit
def test_holiday_confound_absence_thin_block_then_recovery(config) -> None:
    holiday_config = config.model_copy(
        update={
            "cohort": config.cohort.model_copy(
                update={
                    "stable_users": 0,
                    "drift_users": 0,
                    "confound_users": 2,
                    "duration_days": 120,
                }
            ),
            "presence": config.presence.model_copy(
                update={
                    "weekday_rhythm_probability": 0.0,
                    "daily_presence_probability": 1.0,
                    "random_absence_probability": 0.0,
                    "thin_day_probability": 0.0,
                }
            ),
            "outliers": config.outliers.model_copy(update={"probability": 0.0}),
            "confounds": config.confounds.model_copy(
                update={
                    "holiday": config.confounds.holiday.model_copy(
                        update={
                            "start_min_day": 50,
                            "start_max_day": 50,
                            "duration_min_days": 10,
                            "duration_max_days": 10,
                        }
                    )
                }
            ),
        }
    )

    holiday_user = next(
        user
        for user in generate_cohorts(holiday_config).confound
        if user.confound_kind == ConfoundKind.HOLIDAY
    )

    block = [
        day
        for day in holiday_user.ground_truth
        if holiday_user.confound_start_day <= day.day_index < holiday_user.confound_end_day
    ]
    assert any(not day.present for day in block)
    assert any(day.present and not day.usable_day for day in block)
    assert all(day.drift_component == 0.0 for day in block)

    feature = "flight_time_median_ms"
    pre = [
        day.feature_groups["keystroke"][feature]
        for day in holiday_user.days
        if 20 <= (day.date - COHORT_START_DATE).days < holiday_user.confound_start_day
    ]
    post = [
        day.feature_groups["keystroke"][feature]
        for day in holiday_user.days
        if holiday_user.confound_end_day + 10
        <= (day.date - COHORT_START_DATE).days
        < holiday_user.confound_end_day + 40
    ]
    assert abs(float(np.mean(pre)) - float(np.mean(post))) < 20.0


@pytest.mark.synthetic
@pytest.mark.unit
def test_illness_confound_degrades_then_fully_recovers_without_permanent_shift(config) -> None:
    illness_config = config.model_copy(
        update={
            "cohort": config.cohort.model_copy(
                update={
                    "stable_users": 0,
                    "drift_users": 0,
                    "confound_users": 2,
                    "duration_days": 120,
                }
            ),
            "presence": config.presence.model_copy(
                update={
                    "weekday_rhythm_probability": 0.0,
                    "daily_presence_probability": 1.0,
                    "random_absence_probability": 0.0,
                    "thin_day_probability": 0.0,
                }
            ),
            "outliers": config.outliers.model_copy(update={"probability": 0.0}),
            "confounds": config.confounds.model_copy(
                update={
                    "illness": config.confounds.illness.model_copy(
                        update={
                            "start_min_day": 50,
                            "start_max_day": 50,
                            "duration_min_days": 7,
                            "duration_max_days": 7,
                            "magnitude_sigma": 4.0,
                            "usage_multiplier": 0.45,
                        }
                    )
                }
            ),
        }
    )

    illness_user = next(
        user
        for user in generate_cohorts(illness_config).confound
        if user.confound_kind == ConfoundKind.ILLNESS
    )

    illness_days = [
        day
        for day in illness_user.days
        if illness_user.confound_start_day
        <= (day.date - COHORT_START_DATE).days
        < illness_user.confound_end_day
    ]
    recovered_days = [
        day
        for day in illness_user.days
        if illness_user.confound_end_day + 10
        <= (day.date - COHORT_START_DATE).days
        < illness_user.confound_end_day + 40
    ]
    pre_days = [
        day
        for day in illness_user.days
        if 20 <= (day.date - COHORT_START_DATE).days < illness_user.confound_start_day
    ]

    assert len(illness_days) == 7
    assert all(day.quality.usable_day for day in illness_days)
    assert np.mean([day.feature_groups["usage"]["active_minutes"] for day in illness_days]) < (
        0.65 * np.mean([day.feature_groups["usage"]["active_minutes"] for day in pre_days])
    )
    assert (
        abs(
            float(
                np.mean([day.feature_groups["usage"]["active_minutes"] for day in recovered_days])
            )
            - float(np.mean([day.feature_groups["usage"]["active_minutes"] for day in pre_days]))
        )
        < 25.0
    )
    assert all(
        day.illness_component == 0.0
        for day in illness_user.ground_truth
        if day.day_index >= illness_user.confound_end_day
    )
