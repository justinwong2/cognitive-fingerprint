"""Tier aggregation, recovery reset, and episode bookkeeping."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, replace
from datetime import date

from app.detection.config import DetectionConfig
from app.detection.types import DetectionEpisode, Tier


@dataclass(frozen=True)
class TierUpdate:
    """State-machine output for one detector observation."""

    tier: Tier
    composite_z: float
    feature_group_drift_status: Mapping[str, bool]
    drifting_feature_groups: tuple[str, ...]
    open_episode: DetectionEpisode | None
    recovery_reset: bool = False


class TierStateMachine:
    """Sticky tier transitions with recovery-reset as the only demotion path."""

    def __init__(self, config: DetectionConfig) -> None:
        self._config = config
        self._tier = Tier.TIER_0
        self._tier1_run = 0
        self._tier2_run = 0
        self._recovery_run = 0
        self._episode_sequence = 0
        self._open_episode: DetectionEpisode | None = None

    def observe_usable_day(
        self,
        *,
        user_id: str,
        observed_on: date,
        composite_z: float,
        composite_alarmed: bool,
        feature_cusum_alarms: Mapping[str, bool],
    ) -> TierUpdate:
        """Advance sustain/recovery counters for one usable scored day."""

        group_status = self._group_drift_status(feature_cusum_alarms)
        if abs(composite_z) <= self._config.recovery.recovery_band:
            self._recovery_run += 1
        else:
            self._recovery_run = 0

        if self._recovery_run >= self._config.recovery.recovery_days:
            self._reset_to_tier_zero()
            return self._update(
                composite_z=composite_z,
                group_status=self._empty_group_status(),
                recovery_reset=True,
            )

        if composite_alarmed:
            self._tier1_run += 1
        else:
            self._tier1_run = 0

        if composite_alarmed and self._eligible_drifting_group_count(group_status) >= (
            self._config.tiers.tier2_min_groups
        ):
            self._tier2_run += 1
        else:
            self._tier2_run = 0

        previous_tier = self._tier
        if previous_tier == Tier.TIER_0 and (
            self._tier1_run >= self._config.tiers.tier1_sustain_days
        ):
            self._promote(Tier.TIER_1, user_id=user_id, observed_on=observed_on)
        elif previous_tier == Tier.TIER_1 and (
            self._tier2_run >= self._config.tiers.tier2_sustain_days
        ):
            self._promote(Tier.TIER_2, user_id=user_id, observed_on=observed_on)

        return self._update(composite_z=composite_z, group_status=group_status)

    def observe_thin_day(
        self,
        *,
        feature_cusum_alarms: Mapping[str, bool],
    ) -> TierUpdate:
        """Return current state without advancing sustain or recovery counters."""

        return self.snapshot(composite_z=0.0, feature_cusum_alarms=feature_cusum_alarms)

    def snapshot(
        self,
        *,
        composite_z: float,
        feature_cusum_alarms: Mapping[str, bool],
    ) -> TierUpdate:
        """Return current state without mutating counters."""

        return self._update(
            composite_z=composite_z,
            group_status=self._group_drift_status(feature_cusum_alarms),
        )

    def _group_drift_status(self, feature_cusum_alarms: Mapping[str, bool]) -> dict[str, bool]:
        missing_metrics = [
            metric.key for metric in self._config.metrics if metric.key not in feature_cusum_alarms
        ]
        if missing_metrics:
            raise ValueError(
                "CUSUM alarm state is missing configured metrics: "
                + ", ".join(sorted(missing_metrics))
            )

        alarm_counts = {group: 0 for group in self._config.feature_groups}
        for metric in self._config.metrics:
            if feature_cusum_alarms[metric.key]:
                alarm_counts[metric.group] += 1

        return {
            group: count >= self._config.tiers.group_alarm_min_metrics
            for group, count in alarm_counts.items()
        }

    def _empty_group_status(self) -> dict[str, bool]:
        return {group: False for group in self._config.feature_groups}

    def _eligible_drifting_group_count(self, group_status: Mapping[str, bool]) -> int:
        return sum(
            1
            for group, drifting in group_status.items()
            if drifting and self._config.feature_groups[group].counts_toward_multisignal
        )

    def _promote(self, tier: Tier, *, user_id: str, observed_on: date) -> None:
        self._tier = tier
        if self._open_episode is None:
            self._episode_sequence += 1
            self._open_episode = DetectionEpisode(
                episode_id=(f"{user_id}:{observed_on.isoformat()}:{self._episode_sequence}"),
                user_id=user_id,
                started_on=observed_on,
                max_tier=tier,
            )
            return

        if tier > self._open_episode.max_tier:
            self._open_episode = replace(self._open_episode, max_tier=tier)

    def _reset_to_tier_zero(self) -> None:
        self._tier = Tier.TIER_0
        self._tier1_run = 0
        self._tier2_run = 0
        self._recovery_run = 0
        self._open_episode = None

    def _update(
        self,
        *,
        composite_z: float,
        group_status: Mapping[str, bool],
        recovery_reset: bool = False,
    ) -> TierUpdate:
        return TierUpdate(
            tier=self._tier,
            composite_z=composite_z,
            feature_group_drift_status=dict(group_status),
            drifting_feature_groups=tuple(
                group for group, drifting in group_status.items() if drifting
            ),
            open_episode=self._open_episode,
            recovery_reset=recovery_reset,
        )
