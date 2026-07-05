"""Crude slice-1 world generator.

Deliberately thin: per-user baseline means sampled from placeholder population
constants, independent daily Gaussian noise, and every day present and usable.
The world-first latent-state model (AR(1) hidden state, presence model, correlated
features) arrives in slice 2 behind these same interfaces.

This module must never import from a detector/threshold module — the generator
cannot be allowed to see how it is scored (design-doc §14a anti-circularity).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta

import numpy as np

from app.routes.daily_features import DailyFeatureQuality, DailyFeatureVectorRequest
from app.synthetic.config import SyntheticConfig

# Fixed anchor so a generated cohort is fully determined by (master seed, index).
COHORT_START_DATE = date(2026, 1, 1)
SCHEMA_SOURCE = "synthetic_eval"

# Metrics that are physically counts — emitted as rounded, non-negative values.
_INTEGER_METRICS = frozenset({"pause_count", "movement_count", "session_count"})
# Metrics bounded to the unit interval by construction.
_UNIT_INTERVAL_METRICS = frozenset({"path_efficiency", "routine_variability"})


@dataclass(frozen=True)
class GeneratedUser:
    """One synthetic user and their ordered, streamable day sequence."""

    user_id: str
    device_id: str
    cohort: str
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

    # Per-user baseline mean for each metric = population mean + between-user draw.
    baseline: dict[tuple[str, str], float] = {}
    for group, metrics in config.feature_groups.items():
        for metric_name, constants in metrics.items():
            drawn = constants.population_mean + rng.normal(0.0, constants.between_user_sd)
            baseline[(group, metric_name)] = drawn

    onset = config.drift.onset_day if is_drift else None
    user_id = f"syn_{cohort}_{user_index:04d}"
    device_id = f"dev_syn_{user_index:04d}"

    days: list[DailyFeatureVectorRequest] = []
    for day_index in range(config.cohort.duration_days):
        drift_fraction = _drift_multiplier(day_index, config) if is_drift else 0.0

        feature_groups: dict[str, dict[str, float]] = {}
        session_count_metric = 1
        for group, metrics in config.feature_groups.items():
            emitted: dict[str, float] = {}
            for metric_name, constants in metrics.items():
                noise = rng.normal(0.0, constants.daily_noise_sd)
                # Drift is expressed in per-user daily-noise σ units, applied to
                # every metric so detection is multi-signal by construction.
                drift_shift = (
                    drift_fraction * config.drift.magnitude_sigma * constants.daily_noise_sd
                )
                raw = baseline[(group, metric_name)] + noise + drift_shift
                value = _clamp_metric(metric_name, raw)
                emitted[metric_name] = value
                if group == "usage" and metric_name == "session_count":
                    session_count_metric = max(1, int(value))
            feature_groups[group] = emitted

        vector_date = COHORT_START_DATE + timedelta(days=day_index)
        days.append(
            DailyFeatureVectorRequest(
                user_id=user_id,
                device_id=device_id,
                date=vector_date,
                schema_version=config.schema_version,
                feature_groups=feature_groups,
                quality=DailyFeatureQuality(
                    usable_day=True,
                    session_count=session_count_metric,
                    source=SCHEMA_SOURCE,
                ),
            )
        )

    return GeneratedUser(
        user_id=user_id,
        device_id=device_id,
        cohort=cohort,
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
