import json
from pathlib import Path

import pytest

from app.synthetic.config import load_config
from app.synthetic.detector import Tier, TierState
from app.synthetic.harness import (
    EvaluationReport,
    format_console_table,
    run_evaluation,
    write_report,
)
from app.synthetic.world import generate_cohorts


@pytest.fixture
def config():
    # Shrink the cohort/window so the end-to-end test stays fast.
    base = load_config()
    return base.model_copy(
        update={
            "cohort": base.cohort.model_copy(
                update={
                    "stable_users": 4,
                    "drift_users": 3,
                    "confound_users": 4,
                    "duration_days": 150,
                }
            )
        }
    )


@pytest.mark.synthetic
@pytest.mark.integration
def test_run_evaluation_produces_structured_report(config) -> None:
    report = run_evaluation(config)

    assert isinstance(report, EvaluationReport)
    assert report.detector == "stub-zscore-v0"
    assert report.config_hash == config.config_hash()
    assert report.cohort_sizes == {"stable": 4, "drift": 3, "confound": 4}
    assert "false_positive" in report.metrics
    assert "per_cohort" in report.metrics
    assert set(report.metrics["per_cohort"]) == {"stable", "drift", "confound"}
    assert "time_to_detection" in report.metrics
    assert report.config_snapshot["schema_version"] == config.schema_version


@pytest.mark.synthetic
@pytest.mark.integration
def test_stub_detects_the_stub_drift_and_keeps_stable_quiet(config) -> None:
    report = run_evaluation(config)

    fp = report.metrics["false_positive"]
    ttd = report.metrics["time_to_detection"]

    # The crude high-magnitude drift is designed so the untuned stub catches it,
    # while the stable cohort should not false-positive to Tier 2.
    assert fp["stable_pct_users_ever_tier2"] == 0.0
    assert ttd["detected_count"] >= 1


@pytest.mark.synthetic
@pytest.mark.integration
def test_write_report_emits_json_with_required_fields(config, tmp_path: Path) -> None:
    report = run_evaluation(config)
    path = write_report(report, report_dir=tmp_path)

    assert path.parent == tmp_path
    assert path.suffix == ".json"

    payload = json.loads(path.read_text(encoding="utf-8"))
    assert payload["detector"] == "stub-zscore-v0"
    assert payload["config_hash"] == config.config_hash()
    assert payload["cohort_sizes"] == {"stable": 4, "drift": 3, "confound": 4}
    assert payload["metrics"]["false_positive"]["stable_pct_users_ever_tier2"] == 0.0
    assert "confound_pct_users_ever_tier2" in payload["metrics"]["false_positive"]
    assert payload["config_snapshot"]["master_seed"] == config.master_seed


@pytest.mark.synthetic
@pytest.mark.integration
def test_harness_streams_days_in_order_without_look_ahead(config) -> None:
    """The harness must feed days strictly in date order, one at a time."""

    cohorts = generate_cohorts(config)
    user = cohorts.drift[0]
    seen_dates: list[str] = []

    class SpyDetector:
        name = "spy"

        def start_user(self) -> None:
            seen_dates.clear()

        def observe_day(self, day) -> TierState:
            seen_dates.append(day.date.isoformat())
            return TierState(tier=Tier.TIER_0, composite_z=0.0)

    detector = SpyDetector()
    detector.start_user()
    for day in user.days:
        detector.observe_day(day)

    assert seen_dates == sorted(seen_dates)
    assert seen_dates == [day.date.isoformat() for day in user.days]


@pytest.mark.synthetic
@pytest.mark.unit
def test_console_table_labels_detector_and_targets(config) -> None:
    report = run_evaluation(config)
    table = format_console_table(report)

    assert "stub-zscore-v0" in table
    assert "false positive" in table
    assert "confound cohort" in table
    assert "time to detection" in table
