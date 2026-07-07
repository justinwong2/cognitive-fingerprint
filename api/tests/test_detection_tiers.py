from __future__ import annotations

import random
from datetime import date, timedelta

import pytest

from app.detection.config import DetectionConfig
from app.detection.cusum import CusumAccumulator
from app.detection.tiers import TierStateMachine
from app.detection.types import Tier


def _with_tier_knobs(
    config: DetectionConfig,
    *,
    group_alarm_min_metrics: int | None = None,
    tier1_sustain_days: int | None = None,
    tier2_min_groups: int | None = None,
    tier2_sustain_days: int | None = None,
    recovery_days: int | None = None,
) -> DetectionConfig:
    tier_updates: dict[str, int] = {}
    if group_alarm_min_metrics is not None:
        tier_updates["group_alarm_min_metrics"] = group_alarm_min_metrics
    if tier1_sustain_days is not None:
        tier_updates["tier1_sustain_days"] = tier1_sustain_days
    if tier2_min_groups is not None:
        tier_updates["tier2_min_groups"] = tier2_min_groups
    if tier2_sustain_days is not None:
        tier_updates["tier2_sustain_days"] = tier2_sustain_days

    recovery_updates: dict[str, int] = {}
    if recovery_days is not None:
        recovery_updates["recovery_days"] = recovery_days

    return config.model_copy(
        update={
            "tiers": config.tiers.model_copy(update=tier_updates),
            "recovery": config.recovery.model_copy(update=recovery_updates),
        }
    )


def _feature_alarm_states(
    *,
    keystroke: bool = False,
    mouse: bool = False,
    usage: bool = False,
) -> dict[str, bool]:
    return {
        "keystroke.flight_time_median_ms": keystroke,
        "keystroke.typing_speed_keys_per_min": keystroke,
        "mouse.movement_speed_mean": mouse,
        "usage.active_minutes": usage,
    }


def _observe(
    machine: TierStateMachine,
    *,
    day_index: int,
    composite_z: float,
    composite_alarmed: bool,
    feature_alarm_states: dict[str, bool],
):
    return machine.observe_usable_day(
        user_id="usr_tiers_test",
        observed_on=date(2026, 1, 1) + timedelta(days=day_index),
        composite_z=composite_z,
        composite_alarmed=composite_alarmed,
        feature_cusum_alarms=feature_alarm_states,
    )


@pytest.mark.detection
@pytest.mark.unit
def test_tier_state_machine_random_sequences_never_make_illegal_transition(
    detection_config: DetectionConfig,
) -> None:
    config = _with_tier_knobs(
        detection_config,
        group_alarm_min_metrics=1,
        tier1_sustain_days=2,
        tier2_min_groups=2,
        tier2_sustain_days=2,
        recovery_days=3,
    )

    rng = random.Random(20260706)
    for sequence_index in range(50):
        machine = TierStateMachine(config)
        previous_tier = Tier.TIER_0
        for day_index in range(60):
            recovering = rng.random() < 0.20
            composite_alarmed = rng.random() < 0.45
            feature_alarm_states = _feature_alarm_states(
                keystroke=rng.random() < 0.50,
                mouse=rng.random() < 0.50,
                usage=rng.random() < 0.50,
            )
            update = _observe(
                machine,
                day_index=(sequence_index * 100) + day_index,
                composite_z=0.0 if recovering else 2.0,
                composite_alarmed=composite_alarmed,
                feature_alarm_states=feature_alarm_states,
            )

            transition = (previous_tier, update.tier)
            assert (
                transition
                not in {
                    (Tier.TIER_0, Tier.TIER_2),
                    (Tier.TIER_1, Tier.TIER_0),
                    (Tier.TIER_2, Tier.TIER_1),
                }
                or update.recovery_reset
            )
            if update.tier == Tier.TIER_0 and previous_tier != Tier.TIER_0:
                assert update.recovery_reset
            previous_tier = update.tier


@pytest.mark.detection
@pytest.mark.unit
def test_recovery_reset_erases_cusum_head_start(
    detection_config: DetectionConfig,
) -> None:
    config = _with_tier_knobs(
        detection_config,
        group_alarm_min_metrics=1,
        tier1_sustain_days=2,
        tier2_min_groups=2,
        tier2_sustain_days=2,
        recovery_days=3,
    )

    def run_stream(*, include_dip_and_recovery: bool) -> int:
        machine = TierStateMachine(config)
        feature_cusums = {
            key: CusumAccumulator(threshold_h=3.0, allowance_k=0.5)
            for key in _feature_alarm_states()
        }
        composite_cusum = CusumAccumulator(threshold_h=3.0, allowance_k=0.5)
        day_index = 0

        def feed(composite_z: float, feature_z: float) -> Tier:
            nonlocal day_index
            for accumulator in feature_cusums.values():
                accumulator.observe(feature_z)
            composite_cusum.observe(composite_z)
            update = _observe(
                machine,
                day_index=day_index,
                composite_z=composite_z,
                composite_alarmed=composite_cusum.alarmed,
                feature_alarm_states={
                    key: accumulator.alarmed for key, accumulator in feature_cusums.items()
                },
            )
            if update.recovery_reset:
                composite_cusum.reset()
                for accumulator in feature_cusums.values():
                    accumulator.reset()
            day_index += 1
            return update.tier

        if include_dip_and_recovery:
            for _ in range(3):
                feed(composite_z=2.0, feature_z=2.0)
            for _ in range(config.recovery.recovery_days):
                feed(composite_z=0.0, feature_z=0.0)

        for drift_day_index in range(1, 8):
            if feed(composite_z=2.0, feature_z=2.0) == Tier.TIER_2:
                return drift_day_index
        raise AssertionError("scripted drift never reached Tier 2")

    assert run_stream(include_dip_and_recovery=True) >= run_stream(include_dip_and_recovery=False)


@pytest.mark.detection
@pytest.mark.unit
def test_usage_group_does_not_count_toward_tier_two_multisignal(
    detection_config: DetectionConfig,
) -> None:
    config = _with_tier_knobs(
        detection_config,
        group_alarm_min_metrics=1,
        tier1_sustain_days=1,
        tier2_min_groups=2,
        tier2_sustain_days=1,
    )

    keystroke_usage = TierStateMachine(config)
    first = _observe(
        keystroke_usage,
        day_index=0,
        composite_z=2.0,
        composite_alarmed=True,
        feature_alarm_states=_feature_alarm_states(keystroke=True, usage=True),
    )
    second = _observe(
        keystroke_usage,
        day_index=1,
        composite_z=2.0,
        composite_alarmed=True,
        feature_alarm_states=_feature_alarm_states(keystroke=True, usage=True),
    )
    assert first.tier == Tier.TIER_1
    assert second.tier == Tier.TIER_1
    assert second.feature_group_drift_status == {
        "keystroke": True,
        "mouse": False,
        "usage": True,
    }

    keystroke_mouse = TierStateMachine(config)
    assert (
        _observe(
            keystroke_mouse,
            day_index=0,
            composite_z=2.0,
            composite_alarmed=True,
            feature_alarm_states=_feature_alarm_states(keystroke=True, mouse=True),
        ).tier
        == Tier.TIER_1
    )
    assert (
        _observe(
            keystroke_mouse,
            day_index=1,
            composite_z=2.0,
            composite_alarmed=True,
            feature_alarm_states=_feature_alarm_states(keystroke=True, mouse=True),
        ).tier
        == Tier.TIER_2
    )


def _with_linguistic_group(config: DetectionConfig) -> DetectionConfig:
    """Extend a fixture config with the linguistic group (M3 rework B3)."""

    payload = config.model_dump(mode="json")
    payload["feature_groups"]["linguistic"] = {"counts_toward_multisignal": True}
    payload["metrics"].append(
        {
            "group": "linguistic",
            "metric": "idea_density_per_10_words",
            "direction": "lower_worse",
            "source_tag": "researched",
        }
    )
    return DetectionConfig.model_validate(payload)


def _linguistic_alarm_states(
    *,
    keystroke: bool = False,
    mouse: bool = False,
    usage: bool = False,
    linguistic: bool = False,
) -> dict[str, bool]:
    return {
        **_feature_alarm_states(keystroke=keystroke, mouse=mouse, usage=usage),
        "linguistic.idea_density_per_10_words": linguistic,
    }


@pytest.mark.detection
@pytest.mark.unit
def test_linguistic_group_counts_toward_tier_two_multisignal(
    detection_config: DetectionConfig,
) -> None:
    """Mirror of the usage-exclusion test: keystroke+linguistic is a valid
    two-group Tier 2 confirmation, keystroke+usage is not."""

    config = _with_linguistic_group(
        _with_tier_knobs(
            detection_config,
            group_alarm_min_metrics=1,
            tier1_sustain_days=1,
            tier2_min_groups=2,
            tier2_sustain_days=1,
        )
    )

    keystroke_linguistic = TierStateMachine(config)
    first = _observe(
        keystroke_linguistic,
        day_index=0,
        composite_z=2.0,
        composite_alarmed=True,
        feature_alarm_states=_linguistic_alarm_states(keystroke=True, linguistic=True),
    )
    second = _observe(
        keystroke_linguistic,
        day_index=1,
        composite_z=2.0,
        composite_alarmed=True,
        feature_alarm_states=_linguistic_alarm_states(keystroke=True, linguistic=True),
    )
    assert first.tier == Tier.TIER_1
    assert second.tier == Tier.TIER_2
    assert second.feature_group_drift_status == {
        "keystroke": True,
        "mouse": False,
        "usage": False,
        "linguistic": True,
    }

    keystroke_usage = TierStateMachine(config)
    for day_index in range(2):
        state = _observe(
            keystroke_usage,
            day_index=day_index,
            composite_z=2.0,
            composite_alarmed=True,
            feature_alarm_states=_linguistic_alarm_states(keystroke=True, usage=True),
        )
    assert state.tier == Tier.TIER_1


@pytest.mark.detection
@pytest.mark.unit
def test_episodes_open_close_and_record_max_tier(
    detection_config: DetectionConfig,
) -> None:
    config = _with_tier_knobs(
        detection_config,
        group_alarm_min_metrics=1,
        tier1_sustain_days=1,
        tier2_min_groups=2,
        tier2_sustain_days=1,
        recovery_days=2,
    )
    machine = TierStateMachine(config)

    tier1 = _observe(
        machine,
        day_index=0,
        composite_z=2.0,
        composite_alarmed=True,
        feature_alarm_states=_feature_alarm_states(keystroke=True, mouse=True),
    )
    assert tier1.tier == Tier.TIER_1
    assert tier1.open_episode is not None
    first_episode_id = tier1.open_episode.episode_id
    assert tier1.open_episode.max_tier == Tier.TIER_1

    tier2 = _observe(
        machine,
        day_index=1,
        composite_z=2.0,
        composite_alarmed=True,
        feature_alarm_states=_feature_alarm_states(keystroke=True, mouse=True),
    )
    assert tier2.tier == Tier.TIER_2
    assert tier2.open_episode is not None
    assert tier2.open_episode.episode_id == first_episode_id
    assert tier2.open_episode.max_tier == Tier.TIER_2

    assert (
        _observe(
            machine,
            day_index=2,
            composite_z=0.0,
            composite_alarmed=False,
            feature_alarm_states=_feature_alarm_states(),
        ).tier
        == Tier.TIER_2
    )
    recovered = _observe(
        machine,
        day_index=3,
        composite_z=0.0,
        composite_alarmed=False,
        feature_alarm_states=_feature_alarm_states(),
    )
    assert recovered.tier == Tier.TIER_0
    assert recovered.open_episode is None
    assert recovered.recovery_reset

    second_tier1 = _observe(
        machine,
        day_index=4,
        composite_z=2.0,
        composite_alarmed=True,
        feature_alarm_states=_feature_alarm_states(keystroke=True, mouse=True),
    )
    assert second_tier1.open_episode is not None
    assert second_tier1.open_episode.episode_id != first_episode_id


@pytest.mark.detection
@pytest.mark.unit
def test_thin_days_advance_neither_sustain_nor_recovery_counters(
    detection_config: DetectionConfig,
) -> None:
    config = _with_tier_knobs(
        detection_config,
        group_alarm_min_metrics=1,
        tier1_sustain_days=2,
        tier2_min_groups=2,
        tier2_sustain_days=2,
        recovery_days=2,
    )
    machine = TierStateMachine(config)

    first_alarm = _observe(
        machine,
        day_index=0,
        composite_z=2.0,
        composite_alarmed=True,
        feature_alarm_states=_feature_alarm_states(keystroke=True, mouse=True),
    )
    assert first_alarm.tier == Tier.TIER_0

    thin_snapshot = machine.observe_thin_day(
        feature_cusum_alarms=_feature_alarm_states(keystroke=True, mouse=True)
    )
    assert thin_snapshot.tier == Tier.TIER_0

    second_alarm = _observe(
        machine,
        day_index=2,
        composite_z=2.0,
        composite_alarmed=True,
        feature_alarm_states=_feature_alarm_states(keystroke=True, mouse=True),
    )
    assert second_alarm.tier == Tier.TIER_1

    first_recovery = _observe(
        machine,
        day_index=3,
        composite_z=0.0,
        composite_alarmed=False,
        feature_alarm_states=_feature_alarm_states(),
    )
    assert first_recovery.tier == Tier.TIER_1
    assert not first_recovery.recovery_reset

    assert not machine.observe_thin_day(feature_cusum_alarms=_feature_alarm_states()).recovery_reset

    second_recovery = _observe(
        machine,
        day_index=5,
        composite_z=0.0,
        composite_alarmed=False,
        feature_alarm_states=_feature_alarm_states(),
    )
    assert second_recovery.tier == Tier.TIER_0
    assert second_recovery.recovery_reset
