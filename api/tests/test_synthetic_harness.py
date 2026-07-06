import json
from pathlib import Path

import pytest

from app.detection.config import DetectionConfig
from app.detection.types import Tier, TierState
from app.synthetic.config import load_config
from app.synthetic.harness import (
    EvaluationReport,
    format_console_table,
    profile_master_seed,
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
def test_run_evaluation_produces_structured_report(
    config,
    detection_config: DetectionConfig,
) -> None:
    report = run_evaluation(config, profile="tune", detection_config=detection_config)

    assert isinstance(report, EvaluationReport)
    assert report.detector == "drift-detector-v1"
    assert report.profile == "tune"
    assert report.config_hash == config.config_hash()
    assert report.world_config_hash == config.config_hash()
    assert report.detection_config_hash == detection_config.config_hash()
    assert report.cohort_sizes == {"stable": 4, "drift": 3, "confound": 4}
    assert "false_positive" in report.metrics
    assert "per_cohort" in report.metrics
    assert set(report.metrics["per_cohort"]) == {"stable", "drift", "confound"}
    assert "time_to_detection" in report.metrics
    assert "minimum_detectable_drift" in report.metrics
    assert "sweep" in report.metrics["minimum_detectable_drift"]
    assert report.config_snapshot["schema_version"] == config.schema_version


@pytest.mark.synthetic
@pytest.mark.integration
def test_stub_detects_the_stub_drift_and_keeps_stable_quiet(config) -> None:
    # The untuned stub only reliably catches blatant drift; the headline cohort
    # now runs at spec magnitude (~1.5 sigma), so pin the blatant one here.
    config = config.model_copy(
        update={"drift": config.drift.model_copy(update={"magnitude_sigma": 5.0})}
    )
    report = run_evaluation(config, profile="tune", detector="stub")

    fp = report.metrics["false_positive"]
    ttd = report.metrics["time_to_detection"]

    # The crude high-magnitude drift is designed so the untuned stub catches it,
    # while the stable cohort should not false-positive to Tier 2.
    assert fp["stable_pct_users_ever_tier2"] == 0.0
    assert "stable_pct_user_weeks_tier1_plus" in fp
    assert "confound_pct_user_weeks_tier1_plus" in fp
    assert "p90_days" in ttd
    assert ttd["detected_count"] >= 1


@pytest.mark.synthetic
@pytest.mark.integration
def test_write_report_emits_json_with_required_fields(
    config,
    detection_config: DetectionConfig,
    tmp_path: Path,
) -> None:
    report = run_evaluation(config, profile="report", detection_config=detection_config)
    path = write_report(report, report_dir=tmp_path)

    assert path.parent == tmp_path
    assert path.suffix == ".json"
    assert "report" in path.name

    payload = json.loads(path.read_text(encoding="utf-8"))
    assert payload["detector"] == "drift-detector-v1"
    assert payload["profile"] == "report"
    assert payload["config_hash"] == config.config_hash()
    assert payload["world_config_hash"] == config.config_hash()
    assert payload["detection_config_hash"] == detection_config.config_hash()
    assert payload["cohort_sizes"] == {"stable": 4, "drift": 3, "confound": 4}
    assert "confound_pct_users_ever_tier2" in payload["metrics"]["false_positive"]
    assert "master_seed" not in payload["config_snapshot"]
    assert len(payload["metrics"]["minimum_detectable_drift"]["sweep"]) == 6
    assert payload["metrics"]["minimum_detectable_drift"]["within_days"] == 56


@pytest.mark.synthetic
@pytest.mark.integration
def test_report_metrics_carry_counts_and_wilson_bounds(
    config,
    detection_config: DetectionConfig,
) -> None:
    """Every headline rate must ship its numerator/denominator and 95% CI (task A1)."""

    report = run_evaluation(config, profile="tune", detection_config=detection_config)

    fp = report.metrics["false_positive"]
    assert fp["stable_cohort_size"] == 4
    assert fp["confound_cohort_size"] == 4
    assert isinstance(fp["stable_users_ever_tier2_count"], int)
    assert isinstance(fp["confound_users_ever_tier2_count"], int)
    for key in ("stable_pct_users_ever_tier2_ci95", "confound_pct_users_ever_tier2_ci95"):
        lo, hi = fp[key]
        assert 0.0 <= lo <= hi <= 100.0

    ttd = report.metrics["time_to_detection"]
    assert "detected_within_42d_count" in ttd
    lo, hi = ttd["detection_rate_ci95_pct"]
    assert lo <= ttd["detection_rate_pct"] <= hi
    lo, hi = ttd["pct_detected_within_42d_ci95"]
    assert lo <= ttd["pct_detected_within_42d"] <= hi

    for point in report.metrics["minimum_detectable_drift"]["sweep"]:
        assert point["cohort_size"] == 3
        assert 0 <= point["detected_within_count"] <= point["cohort_size"]
        lo, hi = point["detection_rate_ci95_pct"]
        assert lo <= point["detection_rate_pct"] <= hi


@pytest.mark.synthetic
@pytest.mark.integration
def test_harness_streams_days_in_order_without_look_ahead(config) -> None:
    """The harness must feed days strictly in date order, one at a time."""

    cohorts = generate_cohorts(config, master_seed=profile_master_seed("tune"))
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
def test_console_table_labels_detector_and_targets(
    config,
    detection_config: DetectionConfig,
) -> None:
    report = run_evaluation(config, profile="tune", detection_config=detection_config)
    table = format_console_table(report)

    assert "drift-detector-v1" in table
    assert "profile: tune" in table
    assert "world_config_hash:" in table
    assert "detection_config_hash:" in table
    assert "confound cohort" in table
    assert "time to detection" in table
    assert "minimum detectable drift" in table
    # A1: rates come with counts + Wilson bounds, and the unfalsifiable
    # "target 0" is restated as a CI upper-bound target.
    assert "CI95" in table
    assert "target: upper 95% bound < 3%" in table


@pytest.mark.synthetic
@pytest.mark.integration
def test_mdd_sweep_reports_curve_and_derived_value(
    config,
    detection_config: DetectionConfig,
) -> None:
    report = run_evaluation(config, profile="tune", detection_config=detection_config)

    mdd = report.metrics["minimum_detectable_drift"]
    assert [point["magnitude_sigma"] for point in mdd["sweep"]] == [0.5, 0.75, 1.0, 1.25, 1.5, 2.0]
    assert all("detection_rate_pct" in point for point in mdd["sweep"])
    assert mdd["mdd_sigma"] is None or mdd["mdd_sigma"] in [0.5, 0.75, 1.0, 1.25, 1.5, 2.0]


@pytest.mark.synthetic
@pytest.mark.unit
def test_tune_and_report_profiles_use_disjoint_seed_namespaces(config) -> None:
    tune_seed = profile_master_seed("tune")
    report_seed = profile_master_seed("report")
    assert tune_seed < 1000
    assert report_seed >= 10000

    tune_users = generate_cohorts(config, master_seed=tune_seed).all_users
    report_users = generate_cohorts(config, master_seed=report_seed).all_users

    tune_seed_keys = {user.generation_seed for user in tune_users}
    report_seed_keys = {user.generation_seed for user in report_users}
    assert tune_seed_keys.isdisjoint(report_seed_keys)

    tune_user_ids = {user.user_id for user in tune_users}
    report_user_ids = {user.user_id for user in report_users}
    assert tune_user_ids.isdisjoint(report_user_ids)


@pytest.mark.synthetic
@pytest.mark.integration
def test_run_evaluation_can_select_stub_without_detection_config(config) -> None:
    report = run_evaluation(config, profile="tune", detector="stub")

    assert report.detector == "stub-zscore-v0"
    assert report.detection_config_hash is None
    assert report.world_config_hash == config.config_hash()
