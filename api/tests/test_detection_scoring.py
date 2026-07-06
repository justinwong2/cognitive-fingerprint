import math

import numpy as np
import pytest

from app.detection.baseline import freeze_baseline
from app.detection.config import BaselineConfig, DetectionConfig, Direction
from app.detection.scoring import direction_by_metric, score_day


def _baseline_config(*, covariance_shrinkage: float = 0.25) -> BaselineConfig:
    return BaselineConfig(
        baseline_usable_days=3,
        sd_floor=0.001,
        covariance_shrinkage=covariance_shrinkage,
    )


@pytest.mark.detection
@pytest.mark.unit
def test_mahalanobis_distance_matches_hand_computable_correlated_case() -> None:
    stats = freeze_baseline(
        ("metric.a", "metric.b"),
        rows=[
            [0.0, 0.0],
            [2.0, 0.0],
            [2.0, 2.0],
        ],
        config=_baseline_config(covariance_shrinkage=0.25),
    )

    score = score_day(
        metric_keys=("metric.a", "metric.b"),
        values=[2.0, 2.0],
        baseline=stats,
        directions_by_metric={
            "metric.a": Direction.HIGHER_WORSE,
            "metric.b": Direction.HIGHER_WORSE,
        },
    )

    assert score.mahalanobis_d == pytest.approx(math.sqrt(112.0 / 55.0))


@pytest.mark.detection
@pytest.mark.unit
def test_direction_correction_flips_exactly_configured_signs(
    detection_config: DetectionConfig,
) -> None:
    metric_keys = tuple(metric.key for metric in detection_config.metrics)
    stats = freeze_baseline(
        metric_keys,
        rows=[
            [1.0] * len(metric_keys),
            [2.0] * len(metric_keys),
            [3.0] * len(metric_keys),
        ],
        config=_baseline_config(covariance_shrinkage=1.0),
    )

    score = score_day(
        metric_keys=metric_keys,
        values=[3.0] * len(metric_keys),
        baseline=stats,
        directions_by_metric=direction_by_metric(detection_config.metrics),
    )

    for metric in detection_config.metrics:
        raw = score.raw_z_scores[metric.key]
        corrected = score.corrected_z_scores[metric.key]
        if metric.direction == Direction.LOWER_WORSE:
            assert corrected == pytest.approx(-raw)
        else:
            assert corrected == pytest.approx(raw)


@pytest.mark.detection
@pytest.mark.unit
def test_ambiguous_direction_keeps_raw_z_for_future_two_sided_cusum() -> None:
    stats = freeze_baseline(
        ("metric.ambiguous",),
        rows=[
            [1.0],
            [2.0],
            [3.0],
        ],
        config=_baseline_config(covariance_shrinkage=1.0),
    )

    score = score_day(
        metric_keys=("metric.ambiguous",),
        values=[3.0],
        baseline=stats,
        directions_by_metric={"metric.ambiguous": Direction.BOTH},
    )

    assert score.corrected_z_scores["metric.ambiguous"] == pytest.approx(
        score.raw_z_scores["metric.ambiguous"]
    )


@pytest.mark.detection
@pytest.mark.unit
def test_in_sample_composite_reference_makes_stable_day_near_zero() -> None:
    stats = freeze_baseline(
        ("metric.a", "metric.b"),
        rows=[
            [0.0, 0.0],
            [2.0, 0.0],
            [0.0, 2.0],
            [2.0, 2.0],
        ],
        config=BaselineConfig(
            baseline_usable_days=4,
            sd_floor=0.001,
            covariance_shrinkage=1.0,
        ),
    )

    score = score_day(
        metric_keys=("metric.a", "metric.b"),
        values=[0.0, 0.0],
        baseline=stats,
        directions_by_metric={
            "metric.a": Direction.HIGHER_WORSE,
            "metric.b": Direction.HIGHER_WORSE,
        },
    )

    assert stats.composite_reference_mean == pytest.approx(math.sqrt(2.0))
    assert stats.composite_reference_sd == pytest.approx(0.001)
    assert score.composite_z == pytest.approx(0.0, abs=1e-9)
    np.testing.assert_allclose(score.raw_z_vector, [-1.0, -1.0])
