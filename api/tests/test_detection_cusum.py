import pytest

from app.detection.config import CusumConfig
from app.detection.cusum import CusumAccumulator


@pytest.mark.detection
@pytest.mark.unit
def test_one_sided_cusum_accumulates_steady_small_drift_until_alarm() -> None:
    cusum = CusumAccumulator(threshold_h=2.0)

    alarms = [cusum.observe(1.0) for _ in range(4)]

    assert cusum.allowance_k == 0.5
    assert alarms == [False, False, False, True]
    assert cusum.level == pytest.approx(2.0)
    assert cusum.alarmed


@pytest.mark.detection
@pytest.mark.unit
def test_one_sided_cusum_ignores_noise_and_drains_after_dip() -> None:
    cusum = CusumAccumulator(threshold_h=10.0, allowance_k=0.5)

    for z in [0.2, -0.1, 0.3, -0.2, 0.0]:
        assert cusum.observe(z) is False
    assert cusum.level == 0.0

    cusum.observe(2.0)
    cusum.observe(2.0)
    assert cusum.level == pytest.approx(3.0)

    cusum.observe(0.0)
    assert cusum.level == pytest.approx(2.5)
    cusum.observe(0.0)
    assert cusum.level == pytest.approx(2.0)

    cusum.reset()
    assert cusum.level == 0.0
    assert not cusum.alarmed


@pytest.mark.detection
@pytest.mark.unit
def test_two_sided_cusum_alarms_in_either_direction() -> None:
    worsening = CusumAccumulator(threshold_h=2.0, allowance_k=0.5, two_sided=True)
    improvement_or_ambiguous_change = CusumAccumulator(
        threshold_h=2.0,
        allowance_k=0.5,
        two_sided=True,
    )

    for _ in range(4):
        worsening.observe(1.0)
        improvement_or_ambiguous_change.observe(-1.0)

    assert worsening.alarmed
    assert improvement_or_ambiguous_change.alarmed
    assert worsening.positive_level == pytest.approx(2.0)
    assert improvement_or_ambiguous_change.negative_level == pytest.approx(2.0)


@pytest.mark.detection
@pytest.mark.unit
def test_one_sided_cusum_never_alarms_on_improvement() -> None:
    cusum = CusumAccumulator(threshold_h=1.0, allowance_k=0.5)

    alarms = [cusum.observe(-2.0) for _ in range(5)]

    assert alarms == [False, False, False, False, False]
    assert cusum.level == 0.0
    assert not cusum.alarmed


@pytest.mark.detection
@pytest.mark.unit
def test_cusum_allowance_defaults_to_half_and_can_be_config_injected() -> None:
    config = CusumConfig(h_feature=3.0, h_composite=4.0)

    cusum = CusumAccumulator(
        threshold_h=config.h_feature,
        allowance_k=config.allowance_k,
    )

    assert config.allowance_k == 0.5
    assert cusum.allowance_k == 0.5
