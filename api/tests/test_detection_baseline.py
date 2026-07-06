import math

import numpy as np
import pytest

from app.detection.baseline import (
    BaselineAccumulator,
    BaselineNotReadyError,
    freeze_baseline,
)
from app.detection.config import BaselineConfig


def _baseline_config(
    *,
    baseline_usable_days: int = 3,
    sd_floor: float = 0.001,
    covariance_shrinkage: float = 0.25,
) -> BaselineConfig:
    return BaselineConfig(
        baseline_usable_days=baseline_usable_days,
        sd_floor=sd_floor,
        covariance_shrinkage=covariance_shrinkage,
    )


@pytest.mark.detection
@pytest.mark.unit
def test_shrunk_covariance_matches_hand_computed_fixture() -> None:
    stats = freeze_baseline(
        ("metric.a", "metric.b"),
        rows=[
            [0.0, 0.0],
            [2.0, 0.0],
            [2.0, 2.0],
        ],
        config=_baseline_config(covariance_shrinkage=0.25),
    )

    np.testing.assert_allclose(stats.means, [4.0 / 3.0, 2.0 / 3.0])
    np.testing.assert_allclose(stats.sds, [math.sqrt(8.0 / 9.0), math.sqrt(8.0 / 9.0)])
    np.testing.assert_allclose(
        stats.covariance,
        [
            [8.0 / 9.0, 1.0 / 3.0],
            [1.0 / 3.0, 8.0 / 9.0],
        ],
    )


@pytest.mark.detection
@pytest.mark.unit
def test_full_shrinkage_reproduces_diagonal_only_covariance_exactly() -> None:
    stats = freeze_baseline(
        ("metric.a", "metric.b"),
        rows=[
            [0.0, 0.0],
            [2.0, 0.0],
            [2.0, 2.0],
        ],
        config=_baseline_config(covariance_shrinkage=1.0),
    )

    np.testing.assert_allclose(
        stats.covariance,
        [
            [8.0 / 9.0, 0.0],
            [0.0, 8.0 / 9.0],
        ],
    )


@pytest.mark.detection
@pytest.mark.unit
def test_sd_floor_protects_flat_metrics() -> None:
    stats = freeze_baseline(
        ("metric.flat", "metric.varied"),
        rows=[
            [5.0, 10.0],
            [5.0, 12.0],
            [5.0, 14.0],
        ],
        config=_baseline_config(sd_floor=0.5, covariance_shrinkage=1.0),
    )

    np.testing.assert_allclose(stats.sds, [0.5, math.sqrt(8.0 / 3.0)])
    np.testing.assert_allclose(
        stats.covariance,
        [
            [0.25, 0.0],
            [0.0, 8.0 / 3.0],
        ],
    )


@pytest.mark.detection
@pytest.mark.unit
def test_condition_number_guard_rejects_unsafe_covariance_inverse() -> None:
    with pytest.raises(ValueError, match="condition number"):
        freeze_baseline(
            ("metric.large", "metric.tiny"),
            rows=[
                [0.0, 0.0],
                [100_000_000.0, 0.00000001],
                [200_000_000.0, 0.00000002],
            ],
            config=_baseline_config(covariance_shrinkage=1.0),
        )


@pytest.mark.detection
@pytest.mark.unit
def test_baseline_accumulator_refuses_stats_until_freeze() -> None:
    accumulator = BaselineAccumulator(_baseline_config(baseline_usable_days=2))

    assert accumulator.observe(("metric.a",), [1.0]) is None
    with pytest.raises(BaselineNotReadyError):
        _ = accumulator.stats

    frozen = accumulator.observe(("metric.a",), [3.0])
    assert frozen is not None
    assert accumulator.stats is frozen
