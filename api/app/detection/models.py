from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Any, Literal, cast

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

AlertTier = Literal["tier_0", "tier_1", "tier_2"]
FeatureGroup = Literal["keystroke", "linguistic", "mouse", "usage", "composite"]
TrendDirection = Literal["steady", "shifted", "missing"]
TrendConfidence = Literal["low", "medium", "high"]

PROHIBITED_FIELDS = {
    "text",
    "raw_text",
    "keys",
    "key_sequence",
    "mouse_coordinates",
    "window_title",
    "document_name",
}

FEATURE_GROUP_LABELS: dict[FeatureGroup, str] = {
    "keystroke": "Typing rhythm",
    "linguistic": "Writing clarity",
    "mouse": "Mouse steadiness",
    "usage": "Routine shape",
    "composite": "Overall steadiness",
}


class FeatureQuality(BaseModel):
    model_config = ConfigDict(extra="forbid")

    usable_day: bool
    session_count: int = Field(ge=0)
    source: str = Field(max_length=100)


class DailyFeatureVector(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_id: str = Field(min_length=1, max_length=100)
    device_id: str = Field(min_length=1, max_length=100)
    date: date
    schema_version: str = Field(min_length=1, max_length=40)
    feature_groups: dict[str, dict[str, float]]
    quality: FeatureQuality

    @model_validator(mode="before")
    @classmethod
    def reject_prohibited_fields(cls, value: Any) -> Any:
        if isinstance(value, dict):
            _reject_prohibited_fields(value)
        return value

    @field_validator("feature_groups")
    @classmethod
    def validate_feature_groups(
        cls, value: dict[str, dict[str, float]]
    ) -> dict[str, dict[str, float]]:
        allowed_groups = {"keystroke", "linguistic", "mouse", "usage"}
        if not value:
            raise ValueError("at least one feature group is required")
        unknown_groups = set(value) - allowed_groups
        if unknown_groups:
            raise ValueError("unknown feature group")
        for group, features in value.items():
            if not features:
                raise ValueError(f"{group} must contain at least one feature")
        return value


class StoredDailyFeatureVector(DailyFeatureVector):
    ingested_at: datetime = Field(default_factory=lambda: datetime.now(tz=UTC))


class BaselineStats(BaseModel):
    user_id: str
    schema_version: str
    baseline_start: date
    baseline_end: date
    usable_days: int
    feature_means: dict[str, float]
    feature_standard_deviations: dict[str, float]
    cusum_state: dict[str, int] = Field(default_factory=dict)
    updated_at: datetime = Field(default_factory=lambda: datetime.now(tz=UTC))


class DetectionResult(BaseModel):
    user_id: str
    date: date
    composite_deviation: float
    alert_tier: AlertTier
    drifting_feature_groups: list[FeatureGroup]
    recovered_confound: bool
    plain_language_summary: str


class FeatureGroupSummary(BaseModel):
    group: FeatureGroup
    label: str
    direction: TrendDirection
    confidence: TrendConfidence


class TrendPoint(BaseModel):
    date: date
    tier: AlertTier
    composite_deviation: float


class DashboardSummary(BaseModel):
    user_id: str
    current_tier: AlertTier
    overall_label: str = FEATURE_GROUP_LABELS["composite"]
    trend_points: list[TrendPoint]
    feature_group_summaries: list[FeatureGroupSummary]
    last_updated: datetime


class IngestDailyFeaturesResponse(BaseModel):
    accepted: bool
    detection: DetectionResult


def flatten_feature_groups(feature_groups: dict[str, dict[str, float]]) -> dict[str, float]:
    flattened: dict[str, float] = {}
    for group, values in feature_groups.items():
        for name, value in values.items():
            flattened[f"{group}.{name}"] = value
    return flattened


def feature_group_from_key(feature_key: str) -> FeatureGroup:
    group = feature_key.split(".", 1)[0]
    if group in {"keystroke", "linguistic", "mouse", "usage"}:
        return cast(FeatureGroup, group)
    return "composite"


def _reject_prohibited_fields(value: dict[str, Any]) -> None:
    for key, item in value.items():
        if key in PROHIBITED_FIELDS:
            raise ValueError("payload contains prohibited raw-content fields")
        if isinstance(item, dict):
            _reject_prohibited_fields(item)
        elif isinstance(item, list):
            for element in item:
                if isinstance(element, dict):
                    _reject_prohibited_fields(element)
