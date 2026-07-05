"""Synthetic world generator.

The generator is world-first: per-user baselines, per-user variance, and
per-user loadings are sampled from config priors; a hidden AR(1) sluggishness
state advances every calendar day; feature correlations and tired weeks emerge
from that shared state. Presence is part of the world too: absent days emit no
vector and thin days emit an unusable vector.

This module must never import from a detector/threshold module - the generator
cannot be allowed to see how it is scored (design-doc section 14a).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Literal

import numpy as np

from app.routes.daily_features import DailyFeatureQuality, DailyFeatureVectorRequest
from app.synthetic.config import SyntheticConfig

# Fixed anchor so a generated cohort is fully determined by (master seed, index).
COHORT_START_DATE = date(2026, 1, 1)
SCHEMA_SOURCE = "synthetic_eval"

# Metrics that are physically counts - emitted as rounded, non-negative values.
_INTEGER_METRICS = frozenset({"pause_count", "movement_count", "session_count"})
# Metrics bounded to the unit interval by construction.
_UNIT_INTERVAL_METRICS = frozenset({"path_efficiency", "routine_variability"})
# Usage fields depressed on thin days. Routine variability is already bounded
# and stays as a noisy shape feature rather than a volume metric.
_THIN_DAY_USAGE_METRICS = frozenset(
    {"active_minutes", "session_count", "session_length_mean_minutes"}
)
_SD_FLOOR = 1e-9

MetricKey = tuple[str, str]
UsageRhythm = Literal["daily", "weekday"]


@dataclass(frozen=True)
class GeneratedUser:
    """One synthetic user and their ordered, streamable day sequence."""

    user_id: str
    device_id: str
    cohort: str
    usage_rhythm: UsageRhythm
    drift_onset_day: int | None
    days: list[DailyFeatureVectorRequest]


@dataclass(frozen=True)
class Cohorts:
    """The full set of generated cohorts for one evaluation run."""

    stable: list[GeneratedUser]
    drift: list[GeneratedUser]

    @property
    def all_users(self) -> list[GeneratedUser]:
        return [*self.stable, *self.drift]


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


def _apply_thin_day_adjustment(
    config: SyntheticConfig,
    *,
    group: str,
    metric_name: str,
    value: float,
    thin_day: bool,
) -> float:
    if thin_day and group == "usage" and metric_name in _THIN_DAY_USAGE_METRICS:
        return value * config.presence.thin_day_usage_multiplier
    return value


def _drift_multiplier(day_index: int, config: SyntheticConfig) -> float:
    """Fraction of full drift magnitude in effect on ``day_index`` (linear ramp)."""

    drift = config.drift
    if day_index < drift.onset_day:
        return 0.0
    elapsed = day_index - drift.onset_day + 1
    return float(min(1.0, elapsed / drift.ramp_days))


def _generate_user(
    config: SyntheticConfig,
    *,
    user_index: int,
    cohort: str,
    is_drift: bool,
) -> GeneratedUser:
    rng = _user_rng(config.master_seed, user_index)
    baseline, noise_sds, loadings = _draw_user_priors(config, rng)
    usage_rhythm = _sample_usage_rhythm(config, rng)
    latent_state = rng.normal(0.0, config.latent_state.initial_sd)

    onset = config.drift.onset_day if is_drift else None
    user_id = f"syn_{cohort}_{user_index:04d}"
    device_id = f"dev_syn_{user_index:04d}"

    days: list[DailyFeatureVectorRequest] = []
    for day_index in range(config.cohort.duration_days):
        vector_date = COHORT_START_DATE + timedelta(days=day_index)
        latent_state = config.latent_state.ar_coefficient * latent_state + rng.normal(
            0.0, config.latent_state.innovation_sd
        )

        if not _is_present(config, usage_rhythm=usage_rhythm, vector_date=vector_date, rng=rng):
            continue

        thin_day = _is_thin_day(config, rng)
        drift_fraction = _drift_multiplier(day_index, config) if is_drift else 0.0
        drift_state = drift_fraction * config.drift.magnitude_sigma
        outlier_state = (
            rng.normal(0.0, config.outliers.magnitude_sigma)
            if rng.random() < config.outliers.probability
            else 0.0
        )
        day_state = latent_state + drift_state + outlier_state

        feature_groups: dict[str, dict[str, float]] = {}
        session_count_metric = 0
        for group, metrics in config.feature_groups.items():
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
                raw = _apply_thin_day_adjustment(
                    config,
                    group=group,
                    metric_name=metric_name,
                    value=raw,
                    thin_day=thin_day,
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
                    usable_day=not thin_day,
                    session_count=session_count_metric,
                    source=SCHEMA_SOURCE,
                ),
            )
        )

    return GeneratedUser(
        user_id=user_id,
        device_id=device_id,
        cohort=cohort,
        usage_rhythm=usage_rhythm,
        drift_onset_day=onset,
        days=days,
    )


def generate_cohorts(config: SyntheticConfig) -> Cohorts:
    """Generate the stable and drift-stub cohorts deterministically."""

    stable = [
        _generate_user(config, user_index=i, cohort="stable", is_drift=False)
        for i in range(config.cohort.stable_users)
    ]
    # Drift users occupy a disjoint index range so their RNG streams differ.
    drift_offset = config.cohort.stable_users
    drift = [
        _generate_user(config, user_index=drift_offset + i, cohort="drift", is_drift=True)
        for i in range(config.cohort.drift_users)
    ]
    return Cohorts(stable=stable, drift=drift)
