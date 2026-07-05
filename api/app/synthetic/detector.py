"""The streaming detector seam.

A ``Detector`` sees one user's days one at a time, in date order, with no
look-ahead — mirroring production and mechanically blocking future-peeking when
the real M3 detector plugs into this same protocol. The harness is responsible
for feeding days in order and never handing a detector a future day.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import IntEnum
from typing import Protocol, runtime_checkable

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


@runtime_checkable
class Detector(Protocol):
    """Streaming, no-look-ahead detector contract."""

    name: str

    def start_user(self) -> None:
        """Reset all per-user state before that user's first day."""

    def observe_day(self, day: DailyFeatureVectorRequest) -> TierState:
        """Ingest exactly one day and return the current tier state."""
