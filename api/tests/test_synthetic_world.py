import numpy as np
import pytest

from app.routes.daily_features import DailyFeatureVectorRequest
from app.synthetic.config import load_config
from app.synthetic.world import generate_cohorts


@pytest.fixture
def config():
    return load_config()


@pytest.mark.synthetic
@pytest.mark.unit
def test_cohort_sizes_match_config(config) -> None:
    cohorts = generate_cohorts(config)

    assert len(cohorts.stable) == config.cohort.stable_users
    assert len(cohorts.drift) == config.cohort.drift_users
    assert len(cohorts.all_users) == config.cohort.stable_users + config.cohort.drift_users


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
    assert all(user.drift_onset_day == config.drift.onset_day for user in cohorts.drift)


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
                update={"stable_users": 1, "drift_users": 0, "duration_days": 240}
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
                update={"stable_users": 1, "drift_users": 0, "duration_days": 28}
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
