"""Synthetic world generator.

The generator is world-first: per-user baselines, per-user variance, and
per-user loadings are sampled from config priors; hidden AR(1) states advance
every calendar day; feature correlations and tired weeks emerge from those
shared states. Presence is part of the world too: absent days emit no vector
and thin days emit an unusable vector.

The latent space is a small factor model (M3 rework task B2): one global
common-mode "energy" state plus per-domain wobble states. Each group's
``day_state = w_global*global + w_domain*domain``. Drift is injected into the
domain latents (motor + linguistic) with per-user loading jitter; illness and
tired weeks are global-only. That makes decline domain-structured while
confounds are common-mode - the structure the product hypothesis claims
reality has.

This module must never import from a detector/threshold module. The generator
cannot be allowed to see how it is scored (design-doc section 14a).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from enum import Enum
from typing import Literal

import numpy as np
from numpy.typing import NDArray

from app.routes.daily_features import DailyFeatureQuality, DailyFeatureVectorRequest
from app.synthetic.config import SyntheticConfig

# Fixed anchor so a generated cohort is fully determined by (master seed, index).
COHORT_START_DATE = date(2026, 1, 1)
SCHEMA_SOURCE = "synthetic_eval"

# Metrics that are physically counts - emitted as rounded, non-negative values.
_INTEGER_METRICS = frozenset({"pause_count", "movement_count", "session_count"})
# Metrics bounded to the unit interval by construction.
_UNIT_INTERVAL_METRICS = frozenset(
    {"path_efficiency", "routine_variability", "mattr", "semantic_coherence_global"}
)
# Usage fields depressed on thin days and short illnesses. Routine variability is
# already bounded and stays as a noisy shape feature rather than a volume metric.
_LOW_USAGE_METRICS = frozenset({"active_minutes", "session_count", "session_length_mean_minutes"})
_SD_FLOOR = 1e-9

MetricKey = tuple[str, str]
UsageRhythm = Literal["daily", "weekday"]


class ConfoundKind(str, Enum):
    """Generator-only confound labels."""

    NONE = "none"
    HOLIDAY = "holiday"
    ILLNESS = "illness"
    MOTOR_EXCURSION = "motor_excursion"


@dataclass(frozen=True)
class GroundTruthDay:
    """Per-calendar-day generator truth, including days with no emitted vector.

    ``*_observed`` fields are the superposed states an ideal metric-fusion
    detector could at best recover (base wobble + drift/illness); eval-only
    tooling such as the oracle bound must read ONLY those, never the clean
    ``drift_component``.
    """

    day_index: int
    date: date
    global_state: float
    global_observed: float
    domain_states: dict[str, float]
    domain_observed: dict[str, float]
    drift_component: float
    illness_component: float
    excursion_component: float
    present: bool
    usable_day: bool
    confound_kind: ConfoundKind


@dataclass(frozen=True)
class GeneratedUser:
    """One synthetic user and their ordered, streamable day sequence."""

    user_id: str
    device_id: str
    generation_seed: tuple[int, int]
    cohort: str
    usage_rhythm: UsageRhythm
    drift_onset_day: int | None
    drift_onset_date: date | None
    drift_magnitude_sigma: float | None
    drift_ramp_days: int | None
    drift_domain_loadings: dict[str, float]
    confound_kind: ConfoundKind
    confound_start_day: int | None
    confound_end_day: int | None
    ground_truth: list[GroundTruthDay]
    days: list[DailyFeatureVectorRequest]


@dataclass(frozen=True)
class Cohorts:
    """The full set of generated cohorts for one evaluation run."""

    stable: list[GeneratedUser]
    drift: list[GeneratedUser]
    confound: list[GeneratedUser]

    @property
    def all_users(self) -> list[GeneratedUser]:
        return [*self.stable, *self.drift, *self.confound]


def _user_rng(master_seed: int, user_index: int) -> np.random.Generator:
    """Independent, reproducible RNG stream per (master seed, user index)."""

    return np.random.default_rng([master_seed, user_index])


def _clamp_metric(name: str, value: float) -> float:
    if name in _UNIT_INTERVAL_METRICS:
        return float(min(max(value, 0.0), 1.0))
    value = max(value, 0.0)
    if name in _INTEGER_METRICS:
        return float(round(value))
    return float(value)


def _draw_user_priors(
    config: SyntheticConfig,
    rng: np.random.Generator,
) -> tuple[dict[MetricKey, float], dict[MetricKey, float], dict[MetricKey, float]]:
    """Sample per-user means, daily noise scales, and latent-state loadings."""

    baselines: dict[MetricKey, float] = {}
    noise_sds: dict[MetricKey, float] = {}
    loadings: dict[MetricKey, float] = {}
    for group, metrics in config.feature_groups.items():
        for metric_name, constants in metrics.items():
            key = (group, metric_name)
            baselines[key] = constants.population_mean + rng.normal(
                0.0,
                constants.between_user_sd,
            )
            # Per-user variance: a small lognormal draw around the population
            # daily-noise prior keeps users heterogeneous without new YAML knobs.
            noise_sds[key] = max(
                constants.daily_noise_sd * float(rng.lognormal(mean=0.0, sigma=0.15)),
                _SD_FLOOR,
            )
            loading = constants.state_loading + rng.normal(0.0, constants.loading_user_sd)
            if constants.state_loading > 0.0:
                loading = max(0.0, loading)
            elif constants.state_loading < 0.0:
                loading = min(0.0, loading)
            loadings[key] = float(loading)
    return baselines, noise_sds, loadings


def _sample_usage_rhythm(config: SyntheticConfig, rng: np.random.Generator) -> UsageRhythm:
    if rng.random() < config.presence.weekday_rhythm_probability:
        return "weekday"
    return "daily"


def _is_present(
    config: SyntheticConfig,
    *,
    usage_rhythm: UsageRhythm,
    vector_date: date,
    rng: np.random.Generator,
) -> bool:
    if usage_rhythm == "daily":
        rhythm_presence = config.presence.daily_presence_probability
    elif vector_date.weekday() >= 5:
        rhythm_presence = config.presence.weekend_presence_probability
    else:
        rhythm_presence = config.presence.weekday_presence_probability

    if rng.random() >= rhythm_presence:
        return False
    return rng.random() >= config.presence.random_absence_probability


def _is_thin_day(config: SyntheticConfig, rng: np.random.Generator) -> bool:
    return bool(rng.random() < config.presence.thin_day_probability)


def _weekday_multiplier(
    config: SyntheticConfig,
    group: str,
    metric_name: str,
    vector_date: date,
) -> float:
    constants = config.feature_groups[group][metric_name]
    if vector_date.weekday() >= 5:
        return constants.weekend_multiplier
    return constants.weekday_multiplier


def _apply_low_usage_adjustment(
    config: SyntheticConfig,
    *,
    group: str,
    metric_name: str,
    value: float,
    thin_day: bool,
    confound_kind: ConfoundKind,
) -> float:
    if group != "usage" or metric_name not in _LOW_USAGE_METRICS:
        return value
    if thin_day:
        return value * config.presence.thin_day_usage_multiplier
    if confound_kind == ConfoundKind.ILLNESS:
        return value * config.confounds.illness.usage_multiplier
    return value


def _random_int_inclusive(rng: np.random.Generator, low: int, high: int) -> int:
    if high <= low:
        return low
    return int(rng.integers(low, high + 1))


def _draw_drift_curve(
    config: SyntheticConfig,
    rng: np.random.Generator,
) -> tuple[int, int, NDArray[np.float64]]:
    onset_day = _random_int_inclusive(
        rng,
        config.drift.onset_start_day,
        config.drift.onset_end_day,
    )
    ramp_days = _random_int_inclusive(
        rng,
        config.drift.ramp_min_days,
        config.drift.ramp_max_days,
    )

    components = np.zeros(config.cohort.duration_days, dtype=np.float64)
    if config.drift.magnitude_sigma == 0.0 or onset_day >= config.cohort.duration_days:
        return onset_day, ramp_days, components

    effective_ramp_days = min(ramp_days, config.cohort.duration_days - onset_day)
    jitter = rng.normal(0.0, config.drift.daily_jitter_sd, size=effective_ramp_days)
    increments = np.exp(jitter)
    cumulative = np.cumsum(increments) / float(np.sum(increments))
    ramp_end = onset_day + effective_ramp_days
    components[onset_day:ramp_end] = config.drift.magnitude_sigma * cumulative
    if ramp_end < config.cohort.duration_days:
        components[ramp_end:] = config.drift.magnitude_sigma
    return onset_day, ramp_days, components


def _draw_confound_window(
    config: SyntheticConfig,
    rng: np.random.Generator,
    confound_kind: ConfoundKind,
) -> tuple[int | None, int | None]:
    if confound_kind == ConfoundKind.HOLIDAY:
        holiday = config.confounds.holiday
        start = _random_int_inclusive(rng, holiday.start_min_day, holiday.start_max_day)
        duration = _random_int_inclusive(
            rng,
            holiday.duration_min_days,
            holiday.duration_max_days,
        )
        return start, min(start + duration, config.cohort.duration_days)
    if confound_kind == ConfoundKind.ILLNESS:
        illness = config.confounds.illness
        start = _random_int_inclusive(rng, illness.start_min_day, illness.start_max_day)
        duration = _random_int_inclusive(
            rng,
            illness.duration_min_days,
            illness.duration_max_days,
        )
        return start, min(start + duration, config.cohort.duration_days)
    if confound_kind == ConfoundKind.MOTOR_EXCURSION:
        excursion = config.confounds.motor_excursion
        start = _random_int_inclusive(rng, excursion.start_min_day, excursion.start_max_day)
        duration = _random_int_inclusive(
            rng,
            excursion.duration_min_days,
            excursion.duration_max_days,
        )
        return start, min(start + duration, config.cohort.duration_days)
    return None, None


def _holiday_presence(
    config: SyntheticConfig,
    *,
    offset: int,
    rng: np.random.Generator,
) -> tuple[bool, bool]:
    if offset == 0:
        return False, False
    if offset == 1:
        return True, False
    if rng.random() < config.confounds.holiday.thin_probability:
        return True, False
    return False, False


def _is_in_window(day_index: int, start_day: int | None, end_day: int | None) -> bool:
    return start_day is not None and end_day is not None and start_day <= day_index < end_day


def _generate_user(
    config: SyntheticConfig,
    *,
    master_seed: int,
    user_index: int,
    cohort: str,
    is_drift: bool,
    confound_kind: ConfoundKind = ConfoundKind.NONE,
) -> GeneratedUser:
    rng = _user_rng(master_seed, user_index)
    baseline, noise_sds, loadings = _draw_user_priors(config, rng)
    usage_rhythm = _sample_usage_rhythm(config, rng)
    latent_values = {
        name: float(rng.normal(0.0, process.initial_sd))
        for name, process in config.latent_states.items()
    }

    if is_drift:
        drift_onset_day, drift_ramp_days, drift_components = _draw_drift_curve(config, rng)
        drift_onset_date = COHORT_START_DATE + timedelta(days=drift_onset_day)
        drift_magnitude_sigma: float | None = config.drift.magnitude_sigma
        # Per-user drift loading jitter: decline is never a scripted
        # proportional shift across domains (design-doc section 14a).
        drift_domain_loadings = {
            domain: max(0.0, mean_loading + float(rng.normal(0.0, config.drift.loading_user_sd)))
            for domain, mean_loading in config.drift.domain_loadings.items()
        }
    else:
        drift_onset_day = None
        drift_onset_date = None
        drift_magnitude_sigma = None
        drift_ramp_days = None
        drift_components = np.zeros(config.cohort.duration_days, dtype=np.float64)
        drift_domain_loadings = {}

    confound_start_day, confound_end_day = _draw_confound_window(config, rng, confound_kind)
    if confound_kind == ConfoundKind.NONE:
        user_id = f"syn_{master_seed:05d}_{cohort}_{user_index:04d}"
    else:
        user_id = f"syn_{master_seed:05d}_{cohort}_{confound_kind.value}_{user_index:04d}"
    device_id = f"dev_syn_{master_seed:05d}_{user_index:04d}"

    ground_truth: list[GroundTruthDay] = []
    days: list[DailyFeatureVectorRequest] = []
    for day_index in range(config.cohort.duration_days):
        vector_date = COHORT_START_DATE + timedelta(days=day_index)
        for name, process in config.latent_states.items():
            latent_values[name] = process.ar_coefficient * latent_values[name] + float(
                rng.normal(0.0, process.innovation_sd)
            )

        present = _is_present(
            config,
            usage_rhythm=usage_rhythm,
            vector_date=vector_date,
            rng=rng,
        )
        thin_day = _is_thin_day(config, rng) if present else False
        day_confound = ConfoundKind.NONE
        illness_component = 0.0
        excursion_component = 0.0

        if confound_kind == ConfoundKind.HOLIDAY and _is_in_window(
            day_index,
            confound_start_day,
            confound_end_day,
        ):
            day_confound = ConfoundKind.HOLIDAY
            assert confound_start_day is not None
            present, usable_day = _holiday_presence(
                config,
                offset=day_index - confound_start_day,
                rng=rng,
            )
            thin_day = present and not usable_day
        elif confound_kind == ConfoundKind.ILLNESS and _is_in_window(
            day_index,
            confound_start_day,
            confound_end_day,
        ):
            day_confound = ConfoundKind.ILLNESS
            present = True
            thin_day = False
            illness_component = config.confounds.illness.magnitude_sigma
        elif confound_kind == ConfoundKind.MOTOR_EXCURSION and _is_in_window(
            day_index,
            confound_start_day,
            confound_end_day,
        ):
            # Presence is untouched: the user keeps working through a sprained
            # wrist; only the affected domain degrades, then fully recovers.
            day_confound = ConfoundKind.MOTOR_EXCURSION
            excursion_component = config.confounds.motor_excursion.magnitude_sigma

        usable_day = present and not thin_day
        drift_component = float(drift_components[day_index])
        global_state = latent_values["global"]
        global_observed = global_state + illness_component
        domain_states = {name: value for name, value in latent_values.items() if name != "global"}
        excursion_domain = config.confounds.motor_excursion.domain
        domain_observed = {
            name: (
                value
                + drift_domain_loadings.get(name, 0.0) * drift_component
                + (excursion_component if name == excursion_domain else 0.0)
            )
            for name, value in domain_states.items()
        }
        ground_truth.append(
            GroundTruthDay(
                day_index=day_index,
                date=vector_date,
                global_state=global_state,
                global_observed=global_observed,
                domain_states=domain_states,
                domain_observed=domain_observed,
                drift_component=drift_component,
                illness_component=illness_component,
                excursion_component=excursion_component,
                present=present,
                usable_day=usable_day,
                confound_kind=day_confound,
            )
        )

        if not present:
            continue

        # Outlier days stay whole-day shocks applied to every metric's
        # day_state (unchanged from the M2 world) rather than a latent event.
        outlier_state = (
            rng.normal(0.0, config.outliers.magnitude_sigma)
            if rng.random() < config.outliers.probability
            else 0.0
        )

        feature_groups: dict[str, dict[str, float]] = {}
        session_count_metric = 0
        for group, metrics in config.feature_groups.items():
            weights = config.group_state_weights[group]
            domain_value = domain_observed[weights.domain] if weights.domain is not None else 0.0
            day_state = (
                weights.w_global * global_observed + weights.w_domain * domain_value + outlier_state
            )
            emitted: dict[str, float] = {}
            for metric_name in metrics:
                key = (group, metric_name)
                noise_sd = noise_sds[key]
                baseline_with_structure = baseline[key] * _weekday_multiplier(
                    config,
                    group,
                    metric_name,
                    vector_date,
                )
                state_shift = loadings[key] * noise_sd * day_state
                noise = rng.normal(0.0, noise_sd)
                raw = baseline_with_structure + state_shift + noise
                raw = _apply_low_usage_adjustment(
                    config,
                    group=group,
                    metric_name=metric_name,
                    value=raw,
                    thin_day=thin_day,
                    confound_kind=day_confound,
                )
                value = _clamp_metric(metric_name, raw)
                emitted[metric_name] = value
                if group == "usage" and metric_name == "session_count":
                    session_count_metric = max(0, int(value))
            feature_groups[group] = emitted

        days.append(
            DailyFeatureVectorRequest(
                user_id=user_id,
                device_id=device_id,
                date=vector_date,
                schema_version=config.schema_version,
                feature_groups=feature_groups,
                quality=DailyFeatureQuality(
                    usable_day=usable_day,
                    session_count=session_count_metric,
                    source=SCHEMA_SOURCE,
                ),
            )
        )

    return GeneratedUser(
        user_id=user_id,
        device_id=device_id,
        generation_seed=(master_seed, user_index),
        cohort=cohort,
        usage_rhythm=usage_rhythm,
        drift_onset_day=drift_onset_day,
        drift_onset_date=drift_onset_date,
        drift_magnitude_sigma=drift_magnitude_sigma,
        drift_ramp_days=drift_ramp_days,
        drift_domain_loadings=drift_domain_loadings,
        confound_kind=confound_kind,
        confound_start_day=confound_start_day,
        confound_end_day=confound_end_day,
        ground_truth=ground_truth,
        days=days,
    )


def generate_cohorts(config: SyntheticConfig, *, master_seed: int = 0) -> Cohorts:
    """Generate stable, drift, and confound cohorts deterministically."""

    stable = [
        _generate_user(
            config,
            master_seed=master_seed,
            user_index=i,
            cohort="stable",
            is_drift=False,
        )
        for i in range(config.cohort.stable_users)
    ]
    drift_offset = config.cohort.stable_users
    drift = [
        _generate_user(
            config,
            master_seed=master_seed,
            user_index=drift_offset + i,
            cohort="drift",
            is_drift=True,
        )
        for i in range(config.cohort.drift_users)
    ]
    confound_offset = config.cohort.stable_users + config.cohort.drift_users
    confound_kinds = (
        ConfoundKind.HOLIDAY,
        ConfoundKind.ILLNESS,
        ConfoundKind.MOTOR_EXCURSION,
    )
    confound = [
        _generate_user(
            config,
            master_seed=master_seed,
            user_index=confound_offset + i,
            cohort="confound",
            is_drift=False,
            confound_kind=confound_kinds[i % len(confound_kinds)],
        )
        for i in range(config.cohort.confound_users)
    ]
    return Cohorts(stable=stable, drift=drift, confound=confound)
