"""Streaming detector seam and tier result types.

A ``Detector`` sees one user's days one at a time, in date order, with no
look-ahead, mirroring the future production path and the synthetic harness.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from enum import IntEnum
from typing import Mapping, Protocol, runtime_checkable

from app.routes.daily_features import DailyFeatureVectorRequest


class Tier(IntEnum):
    """Alert tiers, matching ``docs/SCHEMAS.md`` (tier_0 / tier_1 / tier_2)."""

    TIER_0 = 0
    TIER_1 = 1
    TIER_2 = 2


@dataclass(frozen=True)
class TierState:
    """A detector's verdict for a single observed day."""

    tier: Tier
    composite_z: float


@dataclass(frozen=True)
class DetectionEpisode:
    """In-memory identity for one sustained drift episode."""

    episode_id: str
    user_id: str
    started_on: date
    max_tier: Tier


@dataclass(frozen=True)
class DetectionResult(TierState):
    """Extensible detector result; the harness currently reads only ``tier``."""

    feature_group_drift_status: Mapping[str, bool] = field(default_factory=dict)
    drifting_feature_groups: tuple[str, ...] = ()
    per_feature_cusum_levels: Mapping[str, float] = field(default_factory=dict)
    group_z_scores: Mapping[str, float] = field(default_factory=dict)
    open_episode: DetectionEpisode | None = None
    recovery_reset: bool = False

    @property
    def open_episode_id(self) -> str | None:
        """Backward-compatible shorthand for downstream dedup keys."""

        return None if self.open_episode is None else self.open_episode.episode_id


@runtime_checkable
class Detector(Protocol):
    """Streaming, no-look-ahead detector contract."""

    name: str

    def start_user(self) -> None:
        """Reset all per-user state before that user's first day."""

    def observe_day(self, day: DailyFeatureVectorRequest) -> TierState:
        """Ingest exactly one day and return the current tier state."""
