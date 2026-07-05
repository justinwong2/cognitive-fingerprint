"""Pydantic-validated loader for the synthetic-world config.

All generator constants and experiment knobs live in ``config/default.yaml`` so
they are editable and reviewable without code changes. Seeds intentionally live
in the harness, never in YAML (design-doc §14a rule 1); this loader has no seed
profile fields on purpose.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any, Self

import yaml
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

DEFAULT_CONFIG_PATH = Path(__file__).parent / "config" / "default.yaml"


class ConfigError(ValueError):
    """Raised when the synthetic config is missing, unparseable, or invalid."""


class MetricConstants(BaseModel):
    """Placeholder population constants for one metric (slice 5 refines these)."""

    population_mean: float
    between_user_sd: float = Field(ge=0.0)
    daily_noise_sd: float = Field(ge=0.0)
    state_loading: float
    loading_user_sd: float = Field(ge=0.0)
    weekday_multiplier: float = Field(gt=0.0)
    weekend_multiplier: float = Field(gt=0.0)

    model_config = ConfigDict(extra="forbid")


class CohortConfig(BaseModel):
    """Sizes and length of the generated cohorts."""

    stable_users: int = Field(ge=0)
    drift_users: int = Field(ge=0)
    confound_users: int = Field(ge=0)
    duration_days: int = Field(ge=1)

    model_config = ConfigDict(extra="forbid")


class DriftConfig(BaseModel):
    """Noisy irregular drift ramp applied to the hidden sluggishness state."""

    magnitude_sigma: float = Field(ge=0.0)
    onset_start_day: int = Field(ge=0)
    onset_end_day: int = Field(ge=0)
    ramp_min_days: int = Field(ge=1)
    ramp_max_days: int = Field(ge=1)
    daily_jitter_sd: float = Field(ge=0.0)

    model_config = ConfigDict(extra="forbid")

    @model_validator(mode="after")
    def validate_ranges(self) -> Self:
        if self.onset_end_day < self.onset_start_day:
            raise ValueError("drift.onset_end_day must be >= onset_start_day")
        if self.ramp_max_days < self.ramp_min_days:
            raise ValueError("drift.ramp_max_days must be >= ramp_min_days")
        return self


class HolidayConfoundConfig(BaseModel):
    """Temporary absence/thin-day block with normal return afterward."""

    start_min_day: int = Field(ge=0)
    start_max_day: int = Field(ge=0)
    duration_min_days: int = Field(ge=1)
    duration_max_days: int = Field(ge=1)
    thin_probability: float = Field(ge=0.0, le=1.0)

    model_config = ConfigDict(extra="forbid")

    @model_validator(mode="after")
    def validate_ranges(self) -> Self:
        if self.start_max_day < self.start_min_day:
            raise ValueError("confounds.holiday.start_max_day must be >= start_min_day")
        if self.duration_max_days < self.duration_min_days:
            raise ValueError("confounds.holiday.duration_max_days must be >= duration_min_days")
        return self


class IllnessConfoundConfig(BaseModel):
    """Temporary degraded-but-present week with reduced usage and recovery."""

    start_min_day: int = Field(ge=0)
    start_max_day: int = Field(ge=0)
    duration_min_days: int = Field(ge=1)
    duration_max_days: int = Field(ge=1)
    magnitude_sigma: float = Field(ge=0.0)
    usage_multiplier: float = Field(ge=0.0, le=1.0)

    model_config = ConfigDict(extra="forbid")

    @model_validator(mode="after")
    def validate_ranges(self) -> Self:
        if self.start_max_day < self.start_min_day:
            raise ValueError("confounds.illness.start_max_day must be >= start_min_day")
        if self.duration_max_days < self.duration_min_days:
            raise ValueError("confounds.illness.duration_max_days must be >= duration_min_days")
        return self


class ConfoundConfig(BaseModel):
    """Generator-only confounds the detector must distinguish from drift."""

    holiday: HolidayConfoundConfig
    illness: IllnessConfoundConfig

    model_config = ConfigDict(extra="forbid")


class StubDetectorConfig(BaseModel):
    """Thresholds for the naive z-score stub (explicitly untuned placeholders)."""

    baseline_usable_days: int = Field(ge=1)
    rolling_window_days: int = Field(ge=1)
    tier1_threshold: float = Field(gt=0.0)
    tier1_sustain_days: int = Field(ge=1)
    tier2_threshold: float = Field(gt=0.0)
    tier2_sustain_days: int = Field(ge=1)

    model_config = ConfigDict(extra="forbid")


class LatentStateConfig(BaseModel):
    """AR(1) hidden sluggishness process shared by a user's feature metrics."""

    ar_coefficient: float = Field(ge=0.0, lt=1.0)
    innovation_sd: float = Field(gt=0.0)
    initial_sd: float = Field(ge=0.0)

    model_config = ConfigDict(extra="forbid")


class PresenceConfig(BaseModel):
    """Personal usage rhythm and low-usage/absence probabilities."""

    weekday_rhythm_probability: float = Field(ge=0.0, le=1.0)
    daily_presence_probability: float = Field(ge=0.0, le=1.0)
    weekday_presence_probability: float = Field(ge=0.0, le=1.0)
    weekend_presence_probability: float = Field(ge=0.0, le=1.0)
    random_absence_probability: float = Field(ge=0.0, le=1.0)
    thin_day_probability: float = Field(ge=0.0, le=1.0)
    thin_day_usage_multiplier: float = Field(ge=0.0, le=1.0)

    model_config = ConfigDict(extra="forbid")


class OutlierConfig(BaseModel):
    """Rare whole-day shocks layered on top of the latent state."""

    probability: float = Field(ge=0.0, le=1.0)
    magnitude_sigma: float = Field(ge=0.0)

    model_config = ConfigDict(extra="forbid")


class SyntheticConfig(BaseModel):
    """Top-level synthetic-world configuration."""

    schema_version: str = Field(min_length=1, max_length=32)
    master_seed: int = Field(ge=0)
    cohort: CohortConfig
    drift: DriftConfig
    confounds: ConfoundConfig
    stub_detector: StubDetectorConfig
    latent_state: LatentStateConfig
    presence: PresenceConfig
    outliers: OutlierConfig
    feature_groups: dict[str, dict[str, MetricConstants]]

    model_config = ConfigDict(extra="forbid")

    @property
    def metric_count(self) -> int:
        return sum(len(metrics) for metrics in self.feature_groups.values())

    def config_hash(self) -> str:
        """Content-addressed hash of the config for the JSON report."""

        payload = json.dumps(self.model_dump(mode="json"), sort_keys=True)
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def load_config(path: str | Path | None = None) -> SyntheticConfig:
    """Load and validate a synthetic config, raising ``ConfigError`` on any fault."""

    config_path = Path(path) if path is not None else DEFAULT_CONFIG_PATH
    try:
        raw = config_path.read_text(encoding="utf-8")
    except OSError as exc:
        raise ConfigError(f"Could not read synthetic config at {config_path}: {exc}") from exc

    try:
        parsed: Any = yaml.safe_load(raw)
    except yaml.YAMLError as exc:
        raise ConfigError(f"Synthetic config at {config_path} is not valid YAML: {exc}") from exc

    if not isinstance(parsed, dict):
        raise ConfigError(f"Synthetic config at {config_path} must be a top-level mapping.")

    try:
        return SyntheticConfig.model_validate(parsed)
    except ValidationError as exc:
        raise ConfigError(f"Synthetic config at {config_path} is invalid:\n{exc}") from exc
