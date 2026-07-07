"""Tests for the oracle detectability bound (plan task A2).

The oracle is eval-only tooling: it consumes generator ground truth and can
therefore never run on the report profile or in any production path.
"""

import pytest

import app.synthetic.__main__ as cli
from app.detection.types import Tier
from app.synthetic.config import load_config
from app.synthetic.harness import run_evaluation
from app.synthetic.oracle_detector import DETECTOR_NAME, OracleDetector
from app.synthetic.world import generate_cohorts


@pytest.fixture
def small_config():
    base = load_config()
    return base.model_copy(
        update={
            "cohort": base.cohort.model_copy(
                update={
                    "stable_users": 3,
                    "drift_users": 2,
                    "confound_users": 2,
                    "duration_days": 150,
                }
            )
        }
    )


def _stream(user, detector) -> list[Tier]:
    detector.start_user()
    return [detector.observe_day(day).tier for day in user.days]


@pytest.mark.synthetic
@pytest.mark.unit
def test_oracle_detects_blatant_drift_after_onset(small_config) -> None:
    config = small_config.model_copy(
        update={"drift": small_config.drift.model_copy(update={"magnitude_sigma": 5.0})}
    )
    cohorts = generate_cohorts(config, master_seed=0)
    user = cohorts.drift[0]
    assert user.drift_onset_date is not None

    detector = OracleDetector(user, config)
    tiers = _stream(user, detector)

    first_tier2 = next((i for i, t in enumerate(tiers) if t >= Tier.TIER_2), None)
    assert first_tier2 is not None
    assert user.days[first_tier2].date >= user.drift_onset_date


@pytest.mark.synthetic
@pytest.mark.unit
def test_oracle_stays_quiet_on_stable_user_with_wide_threshold(small_config) -> None:
    cohorts = generate_cohorts(small_config, master_seed=0)

    for user in cohorts.stable:
        detector = OracleDetector(user, small_config, decision_h=60.0)
        tiers = _stream(user, detector)
        assert all(t < Tier.TIER_2 for t in tiers)


@pytest.mark.synthetic
@pytest.mark.unit
def test_oracle_refuses_report_profile(small_config) -> None:
    with pytest.raises(ValueError, match="report"):
        run_evaluation(small_config, profile="report", detector="oracle")


@pytest.mark.synthetic
@pytest.mark.integration
def test_oracle_runs_end_to_end_on_tune_profile(small_config) -> None:
    report = run_evaluation(small_config, profile="tune", detector="oracle")

    assert report.detector == DETECTOR_NAME
    assert report.detection_config_hash is None
    assert "time_to_detection" in report.metrics
    assert "false_positive" in report.metrics


@pytest.mark.synthetic
@pytest.mark.unit
def test_cli_blocks_oracle_on_report_profile(capsys: pytest.CaptureFixture[str]) -> None:
    exit_code = cli.main(["evaluate", "--detector", "oracle", "--profile", "report"])

    captured = capsys.readouterr()
    assert exit_code == 2
    assert "oracle" in captured.err
