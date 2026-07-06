"""Pydantic-validated loader for file-based detection configuration."""

from __future__ import annotations

import hashlib
import json
from enum import Enum
from pathlib import Path
from typing import Any, Self

import yaml
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

DEFAULT_CONFIG_PATH = Path(__file__).resolve().parents[2] / "config" / "detection.yaml"


class ConfigError(ValueError):
    """Raised when the detection config is missing, unparseable, or invalid."""


class Direction(str, Enum):
    """Per-metric direction convention; corrected z-scores become positive=worse."""

    HIGHER_WORSE = "higher_worse"
    LOWER_WORSE = "lower_worse"
    BOTH = "both"


class SourceTag(str, Enum):
    """Review provenance for each direction-table row."""

    RESEARCHED = "researched"
    DESIGN_DOC = "design-doc"
    ASSUMED = "assumed"


class BaselineConfig(BaseModel):
    """Frozen personal-baseline knobs."""

    baseline_usable_days: int = Field(ge=1)
    sd_floor: float = Field(gt=0.0)
    covariance_shrinkage: float = Field(ge=0.1, le=1.0)

    model_config = ConfigDict(extra="forbid")


class CusumConfig(BaseModel):
    """CUSUM structural allowance and alarm thresholds."""

    allowance_k: float = Field(default=0.5, ge=0.0)
    h_feature: float = Field(gt=0.0)
    h_composite: float = Field(gt=0.0)

    model_config = ConfigDict(extra="forbid")


class TierGateConfig(BaseModel):
    """Tier aggregation and sustain gates."""

    group_alarm_min_metrics: int = Field(ge=1)
    tier1_sustain_days: int = Field(ge=1)
    tier2_min_groups: int = Field(ge=1)
    tier2_sustain_days: int = Field(ge=1)

    model_config = ConfigDict(extra="forbid")


class RecoveryConfig(BaseModel):
    """Recovery-reset guardrails."""

    recovery_band: float = Field(gt=0.0)
    recovery_days: int = Field(ge=1)

    model_config = ConfigDict(extra="forbid")


class FeatureGroupConfig(BaseModel):
    """Per-group tier aggregation metadata."""

    counts_toward_multisignal: bool

    model_config = ConfigDict(extra="forbid")


class MetricDirectionConfig(BaseModel):
    """One direction-table row."""

    group: str = Field(min_length=1)
    metric: str = Field(min_length=1)
    direction: Direction
    source_tag: SourceTag

    model_config = ConfigDict(extra="forbid")

    @property
    def key(self) -> str:
        return f"{self.group}.{self.metric}"


class DetectionConfig(BaseModel):
    """Top-level detector configuration."""

    schema_version: str = Field(min_length=1, max_length=32)
    baseline: BaselineConfig
    cusum: CusumConfig
    tiers: TierGateConfig
    recovery: RecoveryConfig
    feature_groups: dict[str, FeatureGroupConfig] = Field(min_length=1)
    metrics: list[MetricDirectionConfig] = Field(min_length=1)

    model_config = ConfigDict(extra="forbid")

    @model_validator(mode="after")
    def validate_direction_table(self) -> Self:
        seen: set[str] = set()
        for metric in self.metrics:
            if metric.key in seen:
                raise ValueError(f"Duplicate detection metric: {metric.key}")
            seen.add(metric.key)
            if metric.group not in self.feature_groups:
                raise ValueError(
                    f"Detection metric {metric.key} references unknown feature group "
                    f"{metric.group!r}"
                )
        return self

    def config_hash(self) -> str:
        """Content-addressed hash of the config for evaluation reports."""

        payload = json.dumps(self.model_dump(mode="json"), sort_keys=True)
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def load_detection_config(path: str | Path | None = None) -> DetectionConfig:
    """Load and validate a detection config, raising ``ConfigError`` on any fault."""

    config_path = Path(path) if path is not None else DEFAULT_CONFIG_PATH
    try:
        raw = config_path.read_text(encoding="utf-8")
    except OSError as exc:
        raise ConfigError(f"Could not read detection config at {config_path}: {exc}") from exc

    try:
        parsed: Any = yaml.safe_load(raw)
    except yaml.YAMLError as exc:
        raise ConfigError(f"Detection config at {config_path} is not valid YAML: {exc}") from exc

    if not isinstance(parsed, dict):
        raise ConfigError(f"Detection config at {config_path} must be a top-level mapping.")

    try:
        return DetectionConfig.model_validate(parsed)
    except ValidationError as exc:
        raise ConfigError(f"Detection config at {config_path} is invalid:\n{exc}") from exc
