import numpy as np
import pytest

from app.routes.daily_features import DailyFeatureVectorRequest
from app.synthetic.config import load_config
from app.synthetic.world import COHORT_START_DATE, ConfoundKind, generate_cohorts


@pytest.fixture
def config():
    return load_config()


@pytest.fixture
def small_config(config):
    # The default cohort is 300/100/100; shrink for tests that only need the
    # generation plumbing, not the statistics of a full cohort.
    return config.model_copy(
        update={
            "cohort": config.cohort.model_copy(
                update={
                    "stable_users": 6,
                    "drift_users": 4,
                    "confound_users": 4,
                    "duration_days": 150,
                }
            )
        }
    )


@pytest.mark.synthetic
@pytest.mark.unit
def test_cohort_sizes_match_config(small_config) -> None:
    cohorts = generate_cohorts(small_config)

    assert len(cohorts.stable) == small_config.cohort.stable_users
    assert len(cohorts.drift) == small_config.cohort.drift_users
    assert len(cohorts.confound) == small_config.cohort.confound_users
    assert len(cohorts.all_users) == (
        small_config.cohort.stable_users
        + small_config.cohort.drift_users
        + small_config.cohort.confound_users
    )


@pytest.mark.synthetic
@pytest.mark.unit
def test_every_generated_day_is_a_valid_request_model(small_config) -> None:
    cohorts = generate_cohorts(small_config)

    for user in cohorts.all_users:
        # Slice 2 emits no vector for absent calendar days.
        assert len(user.days) <= small_config.cohort.duration_days
        for day in user.days:
            # Generated days ARE the real ingestion model, and re-validate through
            # it (schema compatibility is a property from day one, not a retrofit).
            assert isinstance(day, DailyFeatureVectorRequest)
            revalidated = DailyFeatureVectorRequest.model_validate(day.model_dump(mode="python"))
            assert revalidated.user_id == day.user_id
            metric_count = sum(len(metrics) for metrics in day.feature_groups.values())
            assert metric_count == small_config.metric_count == 24


@pytest.mark.synthetic
@pytest.mark.unit
def test_days_are_strictly_date_ascending(small_config) -> None:
    cohorts = generate_cohorts(small_config)

    for user in cohorts.all_users:
        dates = [day.date for day in user.days]
        assert dates == sorted(dates)
        assert len(set(dates)) == len(dates)


@pytest.mark.synthetic
@pytest.mark.unit
def test_same_seed_is_byte_identical_and_different_seed_differs(small_config) -> None:
    config = small_config
    first = generate_cohorts(config, master_seed=0)
    second = generate_cohorts(config, master_seed=0)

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

    assert snapshot(generate_cohorts(config, master_seed=1)) != snapshot(first)


@pytest.mark.synthetic
@pytest.mark.unit
def test_drift_users_carry_onset_and_stable_users_do_not(small_config) -> None:
    config = small_config
    cohorts = generate_cohorts(config)

    assert all(user.drift_onset_day is None for user in cohorts.stable)
    assert all(user.drift_onset_date is None for user in cohorts.stable)
    assert all(user.drift_magnitude_sigma is None for user in cohorts.stable)
    assert all(user.drift_domain_loadings == {} for user in cohorts.stable)
    for user in cohorts.drift:
        assert user.drift_onset_day is not None
        assert config.drift.onset_start_day <= user.drift_onset_day <= config.drift.onset_end_day
        assert user.drift_onset_date == COHORT_START_DATE.fromordinal(
            COHORT_START_DATE.toordinal() + user.drift_onset_day
        )
        assert user.drift_magnitude_sigma == pytest.approx(config.drift.magnitude_sigma)
        # Per-user jittered, non-negative drift loadings on the domain latents.
        assert set(user.drift_domain_loadings) == set(config.drift.domain_loadings)
        assert all(loading >= 0.0 for loading in user.drift_domain_loadings.values())


@pytest.mark.synthetic
@pytest.mark.unit
def test_unit_interval_metrics_stay_bounded(small_config) -> None:
    cohorts = generate_cohorts(small_config)

    for user in cohorts.all_users:
        for day in user.days:
            assert 0.0 <= day.feature_groups["mouse"]["path_efficiency"] <= 1.0
            assert 0.0 <= day.feature_groups["usage"]["routine_variability"] <= 1.0
            assert 0.0 <= day.feature_groups["linguistic"]["mattr"] <= 1.0
            assert 0.0 <= day.feature_groups["linguistic"]["semantic_coherence_global"] <= 1.0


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


def _signed_corr(user, left: tuple[str, str], right: tuple[str, str], config) -> float:
    """Correlation between two metric series, sign-corrected by their loadings."""

    left_series = _series(user, *left)
    right_series = _series(user, *right)
    left_loading = config.feature_groups[left[0]][left[1]].state_loading
    right_loading = config.feature_groups[right[0]][right[1]].state_loading
    sign = 1.0 if left_loading * right_loading >= 0 else -1.0
    return sign * _corr(left_series, right_series)


@pytest.mark.synthetic
@pytest.mark.unit
def test_within_domain_correlation_exceeds_cross_domain(config) -> None:
    """Factor-model signature: same-domain metrics share global+domain wobble,
    cross-domain pairs share only the global common mode."""

    cohorts = generate_cohorts(_dense_realism_config(config))
    user = cohorts.stable[0]

    within_domain_pairs = [
        # keystroke <-> keystroke and keystroke <-> mouse both ride motor.
        (("keystroke", "flight_time_median_ms"), ("keystroke", "pause_rate_per_100_keys")),
        (("keystroke", "flight_time_median_ms"), ("mouse", "movement_speed_variability")),
        (("mouse", "pause_count"), ("mouse", "pause_duration_mean_ms")),
    ]
    cross_domain_pairs = [
        (
            ("keystroke", "flight_time_median_ms"),
            ("linguistic", "self_correction_rate_per_100_words"),
        ),
        (("mouse", "movement_speed_variability"), ("linguistic", "pronoun_noun_ratio")),
        (("keystroke", "pause_rate_per_100_keys"), ("linguistic", "idea_density_per_10_words")),
    ]

    within = [_signed_corr(user, left, right, config) for left, right in within_domain_pairs]
    cross = [_signed_corr(user, left, right, config) for left, right in cross_domain_pairs]
    mean_within = float(np.mean(within))
    mean_cross = float(np.mean(cross))

    # Both are positively correlated (shared global), but same-domain pairs
    # must correlate distinctly more strongly.
    assert mean_cross > 0.0
    assert mean_within > 0.30
    assert mean_within > mean_cross + 0.10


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
def test_drift_shifts_motor_and_linguistic_domains_but_not_usage(config) -> None:
    """Factor-model drift signature: keystroke, mouse, and linguistic metrics
    shift (by different, per-user-jittered amounts); usage rides the global
    latent only and is drift-blind by construction."""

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

    def delta(group: str, metric: str) -> float:
        return float(
            np.mean([d.feature_groups[group][metric] for d in post])
            - np.mean([d.feature_groups[group][metric] for d in pre])
        )

    deltas = {
        "flight": delta("keystroke", "flight_time_median_ms"),
        "pause_rate": delta("keystroke", "pause_rate_per_100_keys"),
        "speed": delta("mouse", "movement_speed_mean"),
        "self_correction": delta("linguistic", "self_correction_rate_per_100_words"),
        "idea_density": delta("linguistic", "idea_density_per_10_words"),
    }

    # Motor domain shifts.
    assert deltas["flight"] > 20.0
    assert deltas["pause_rate"] > 1.0
    assert deltas["speed"] < -60.0
    # Linguistic domain shifts too (weaker loading, still clear at 6 sigma).
    assert deltas["self_correction"] > 0.5
    assert deltas["idea_density"] < -0.3
    # Different metrics move by different amounts (per-user jitter, loadings).
    assert len({round(abs(value), 1) for value in deltas.values()}) == len(deltas)

    # Usage is drift-blind: normalize by daily noise so the bound is
    # scale-aware (global-latent wander keeps it from being exactly zero).
    active_minutes_noise = config.feature_groups["usage"]["active_minutes"].daily_noise_sd
    assert abs(delta("usage", "active_minutes")) < 1.5 * active_minutes_noise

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

    # No permanent value shift: the pre/post difference must be explained by
    # ordinary latent wander (predicted from ground truth), not a step change.
    feature = "flight_time_median_ms"
    weights = holiday_config.group_state_weights["keystroke"]
    constants = holiday_config.feature_groups["keystroke"][feature]

    def window(days_lo: int, days_hi: int) -> list:
        return [
            day
            for day in holiday_user.days
            if days_lo <= (day.date - COHORT_START_DATE).days < days_hi
        ]

    truth_by_date = {truth.date: truth for truth in holiday_user.ground_truth}

    def mean_metric(days: list) -> float:
        return float(np.mean([day.feature_groups["keystroke"][feature] for day in days]))

    def mean_day_state(days: list) -> float:
        return float(
            np.mean(
                [
                    weights.w_global * truth_by_date[day.date].global_observed
                    + weights.w_domain * truth_by_date[day.date].domain_observed["motor"]
                    for day in days
                ]
            )
        )

    pre = window(20, holiday_user.confound_start_day)
    post = window(holiday_user.confound_end_day + 10, holiday_user.confound_end_day + 40)
    actual_diff = mean_metric(post) - mean_metric(pre)
    predicted_diff = (
        constants.state_loading
        * constants.daily_noise_sd
        * (mean_day_state(post) - mean_day_state(pre))
    )
    assert abs(actual_diff - predicted_diff) < 12.0


@pytest.mark.synthetic
@pytest.mark.unit
def test_motor_excursion_confound_shifts_motor_domain_only_then_recovers(config) -> None:
    """B4 confound: a sustained motor-only step (hand injury / new mouse) that
    keeps presence intact, leaves linguistic+usage untouched, and fully
    recovers - the shape that fools magnitude-only detectors."""

    excursion_config = config.model_copy(
        update={
            "cohort": config.cohort.model_copy(
                update={
                    "stable_users": 0,
                    "drift_users": 0,
                    "confound_users": 3,
                    "duration_days": 150,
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
                    "motor_excursion": config.confounds.motor_excursion.model_copy(
                        update={
                            "start_min_day": 60,
                            "start_max_day": 60,
                            "duration_min_days": 18,
                            "duration_max_days": 18,
                        }
                    )
                }
            ),
        }
    )

    cohorts = generate_cohorts(excursion_config)
    kinds = [user.confound_kind for user in cohorts.confound]
    assert kinds == [ConfoundKind.HOLIDAY, ConfoundKind.ILLNESS, ConfoundKind.MOTOR_EXCURSION]
    user = cohorts.confound[2]
    assert user.confound_start_day == 60
    assert user.confound_end_day == 78

    magnitude = excursion_config.confounds.motor_excursion.magnitude_sigma
    for truth in user.ground_truth:
        assert truth.drift_component == 0.0
        if 60 <= truth.day_index < 78:
            assert truth.excursion_component == magnitude
            assert truth.confound_kind == ConfoundKind.MOTOR_EXCURSION
            # Presence untouched: the user keeps working through the injury.
            assert truth.present
        else:
            assert truth.excursion_component == 0.0

    def window_mean(group: str, metric: str, days_lo: int, days_hi: int) -> float:
        return float(
            np.mean(
                [
                    day.feature_groups[group][metric]
                    for day in user.days
                    if days_lo <= (day.date - COHORT_START_DATE).days < days_hi
                ]
            )
        )

    # Motor metrics shift during the excursion window...
    assert window_mean("keystroke", "flight_time_median_ms", 60, 78) > (
        window_mean("keystroke", "flight_time_median_ms", 20, 60) + 20.0
    )
    assert window_mean("mouse", "movement_speed_mean", 60, 78) < (
        window_mean("mouse", "movement_speed_mean", 20, 60) - 60.0
    )
    # ...while linguistic and usage stay within ordinary wander.
    assert (
        abs(
            window_mean("linguistic", "idea_density_per_10_words", 60, 78)
            - window_mean("linguistic", "idea_density_per_10_words", 20, 60)
        )
        < 0.35
    )
    assert (
        abs(
            window_mean("usage", "active_minutes", 60, 78)
            - window_mean("usage", "active_minutes", 20, 60)
        )
        < 20.0
    )
    # Full recovery: post-window motor values return to within wander of pre.
    assert (
        abs(
            window_mean("keystroke", "flight_time_median_ms", 88, 128)
            - window_mean("keystroke", "flight_time_median_ms", 20, 60)
        )
        < 25.0
    )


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

    # Illness is common-mode (global latent): every group degrades during the
    # window, including motor and linguistic - not just usage volume.
    def group_mean(days, group: str, metric: str) -> float:
        return float(np.mean([day.feature_groups[group][metric] for day in days]))

    assert group_mean(illness_days, "keystroke", "flight_time_median_ms") > (
        group_mean(pre_days, "keystroke", "flight_time_median_ms") + 15.0
    )
    assert group_mean(illness_days, "linguistic", "idea_density_per_10_words") < group_mean(
        pre_days, "linguistic", "idea_density_per_10_words"
    )
    assert group_mean(illness_days, "linguistic", "self_correction_rate_per_100_words") > (
        group_mean(pre_days, "linguistic", "self_correction_rate_per_100_words")
    )
    # And it recovers: keystroke returns to within noise of the pre-window.
    assert (
        abs(
            group_mean(recovered_days, "keystroke", "flight_time_median_ms")
            - group_mean(pre_days, "keystroke", "flight_time_median_ms")
        )
        < 20.0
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
