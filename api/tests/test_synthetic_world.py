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
        assert len(user.days) == config.cohort.duration_days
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
        return [[day.model_dump(mode="json") for day in user.days] for user in cohorts.all_users]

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
