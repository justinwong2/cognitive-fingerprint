import json
from pathlib import Path
from typing import Any

import pytest

import app.synthetic.__main__ as cli
from app.synthetic.harness import EvaluationReport


@pytest.fixture(autouse=True)
def report_into_tmp(monkeypatch: pytest.MonkeyPatch, tmp_path: Path, detection_config) -> Path:  # noqa: ANN001
    """Keep CLI runs from writing into the real api/reports/ directory."""

    def _fake_write(report) -> Path:  # noqa: ANN001
        path = tmp_path / f"{report.detector}.json"
        path.write_text(json.dumps(report.to_dict()), encoding="utf-8")
        return path

    def _fake_load_detection_config(path=None):  # noqa: ANN001, ANN202
        return detection_config

    monkeypatch.setattr(cli, "write_report", _fake_write)
    monkeypatch.setattr(cli, "load_detection_config", _fake_load_detection_config, raising=False)
    return tmp_path


def _minimal_report(
    *,
    detector: str,
    profile: str,
    world_config_hash: str,
    detection_config_hash: str | None,
    applied_overrides: list[dict[str, Any]] | None = None,
) -> EvaluationReport:
    return EvaluationReport(
        detector=detector,
        profile=profile,
        generated_at="2026-07-06T00:00:00+00:00",
        config_hash=world_config_hash,
        world_config_hash=world_config_hash,
        detection_config_hash=detection_config_hash,
        cohort_sizes={"stable": 1, "drift": 1, "confound": 1},
        metrics={},
        config_snapshot={},
        applied_overrides=applied_overrides or [],
    )


@pytest.mark.synthetic
@pytest.mark.integration
def test_cli_evaluate_prints_table_and_report_path(capsys: pytest.CaptureFixture[str]) -> None:
    exit_code = cli.main(["evaluate"])

    out = capsys.readouterr().out
    assert exit_code == 0
    assert "drift-detector-v1" in out
    assert "profile: tune" in out
    assert "report written:" in out


@pytest.mark.synthetic
@pytest.mark.integration
def test_cli_evaluate_reports_config_error_cleanly(
    capsys: pytest.CaptureFixture[str],
    tmp_path: Path,
) -> None:
    missing = tmp_path / "nope.yaml"

    exit_code = cli.main(["evaluate", "--config", str(missing)])

    captured = capsys.readouterr()
    assert exit_code == 2
    assert "error:" in captured.err


@pytest.mark.synthetic
@pytest.mark.integration
def test_cli_evaluate_accepts_report_profile(capsys: pytest.CaptureFixture[str]) -> None:
    exit_code = cli.main(["evaluate", "--profile", "report"])

    out = capsys.readouterr().out
    assert exit_code == 0
    assert "profile: report" in out


@pytest.mark.synthetic
@pytest.mark.integration
def test_cli_evaluate_selects_stub_detector(capsys: pytest.CaptureFixture[str]) -> None:
    exit_code = cli.main(["evaluate", "--detector", "stub"])

    out = capsys.readouterr().out
    assert exit_code == 0
    assert "stub-zscore-v0" in out


@pytest.mark.synthetic
@pytest.mark.unit
def test_cli_evaluate_applies_set_overrides_and_records_them(
    capsys: pytest.CaptureFixture[str],
    monkeypatch: pytest.MonkeyPatch,
    report_into_tmp: Path,
) -> None:
    seen: dict[str, Any] = {}

    def fake_run_evaluation(
        config,
        *,
        profile,
        detector,
        detection_config,
        applied_overrides,
    ):  # noqa: ANN001, ANN202
        seen["stable_users"] = config.cohort.stable_users
        seen["h_composite"] = detection_config.cusum.h_composite
        seen["overrides"] = applied_overrides
        return _minimal_report(
            detector="drift-detector-v1",
            profile=profile,
            world_config_hash=config.config_hash(),
            detection_config_hash=detection_config.config_hash(),
            applied_overrides=applied_overrides,
        )

    monkeypatch.setattr(cli, "run_evaluation", fake_run_evaluation)
    monkeypatch.setattr(cli, "format_console_table", lambda _report: "ok")

    exit_code = cli.main(
        [
            "evaluate",
            "--set",
            "detection.cusum.h_composite=5.0",
            "--set",
            "world.cohorts.stable.size=10",
        ]
    )

    out = capsys.readouterr().out
    assert exit_code == 0
    assert "ok" in out
    assert seen["stable_users"] == 10
    assert seen["h_composite"] == 5.0
    assert seen["overrides"] == [
        {
            "path": "detection.cusum.h_composite",
            "canonical_path": "detection.cusum.h_composite",
            "value": 5.0,
        },
        {
            "path": "world.cohorts.stable.size",
            "canonical_path": "world.cohort.stable_users",
            "value": 10,
        },
    ]

    payload = json.loads((report_into_tmp / "drift-detector-v1.json").read_text(encoding="utf-8"))
    assert payload["applied_overrides"] == seen["overrides"]
    assert payload["world_config_hash"]
    assert payload["detection_config_hash"]


@pytest.mark.synthetic
@pytest.mark.unit
def test_cli_evaluate_rejects_unknown_set_keys(capsys: pytest.CaptureFixture[str]) -> None:
    exit_code = cli.main(["evaluate", "--set", "world.cohorts.stabel.size=10"])

    captured = capsys.readouterr()
    assert exit_code == 2
    assert "Unknown override key" in captured.err
    assert "Valid keys:" in captured.err
    assert "world.cohorts.stable.size" in captured.err


@pytest.mark.synthetic
@pytest.mark.unit
def test_cli_evaluate_reports_set_type_errors(capsys: pytest.CaptureFixture[str]) -> None:
    exit_code = cli.main(["evaluate", "--set", "detection.cusum.h_composite=not-a-number"])

    captured = capsys.readouterr()
    assert exit_code == 2
    assert "h_composite" in captured.err
    assert "valid number" in captured.err


@pytest.mark.synthetic
@pytest.mark.unit
def test_cli_rejects_seed_flag(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as excinfo:
        cli.main(["evaluate", "--seed", "123"])

    captured = capsys.readouterr()
    assert excinfo.value.code == 2
    assert "unrecognized arguments" in captured.err


@pytest.mark.synthetic
@pytest.mark.unit
def test_cli_rejects_seed_set_override(capsys: pytest.CaptureFixture[str]) -> None:
    exit_code = cli.main(["evaluate", "--set", "world.seed=123"])

    captured = capsys.readouterr()
    assert exit_code == 2
    assert "Seed overrides are not supported" in captured.err


@pytest.mark.synthetic
@pytest.mark.unit
def test_cli_writes_distinct_stub_and_drift_reports(
    monkeypatch: pytest.MonkeyPatch,
    report_into_tmp: Path,
) -> None:
    def fake_run_evaluation(
        config,
        *,
        profile,
        detector,
        detection_config,
        applied_overrides,
    ):  # noqa: ANN001, ANN202
        detector_name = "stub-zscore-v0" if detector == "stub" else "drift-detector-v1"
        return _minimal_report(
            detector=detector_name,
            profile=profile,
            world_config_hash=config.config_hash(),
            detection_config_hash=(
                None if detection_config is None else detection_config.config_hash()
            ),
            applied_overrides=applied_overrides,
        )

    monkeypatch.setattr(cli, "run_evaluation", fake_run_evaluation)
    monkeypatch.setattr(cli, "format_console_table", lambda report: f"detector: {report.detector}")

    assert cli.main(["evaluate", "--detector", "drift"]) == 0
    assert cli.main(["evaluate", "--detector", "stub"]) == 0

    drift = json.loads((report_into_tmp / "drift-detector-v1.json").read_text(encoding="utf-8"))
    stub = json.loads((report_into_tmp / "stub-zscore-v0.json").read_text(encoding="utf-8"))
    assert drift["detector"] == "drift-detector-v1"
    assert stub["detector"] == "stub-zscore-v0"


@pytest.mark.synthetic
@pytest.mark.integration
def test_cli_seed_demo_prints_seed_summary(
    capsys: pytest.CaptureFixture[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class FakeResult:
        scenario = "stable"
        user_id = "usr_demo_001"
        device_id = "dev_real_001"
        start_date = "2026-03-07"
        end_date = "2026-07-04"
        posted_count = 120
        skipped_absent_days = 0

    def fake_run_seed_demo(*_args, **_kwargs):  # noqa: ANN002, ANN003, ANN202
        return FakeResult()

    monkeypatch.setattr(cli, "run_seed_demo", fake_run_seed_demo)

    exit_code = cli.main(
        [
            "seed-demo",
            "--scenario",
            "stable",
            "--device-id",
            "dev_real_001",
        ]
    )

    out = capsys.readouterr().out
    assert exit_code == 0
    assert "seeded 120 synthetic_demo rows" in out
    assert "usr_demo_001" in out
    assert "2026-03-07..2026-07-04" in out
