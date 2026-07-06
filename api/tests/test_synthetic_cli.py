from pathlib import Path

import pytest

import app.synthetic.__main__ as cli


@pytest.fixture(autouse=True)
def report_into_tmp(monkeypatch: pytest.MonkeyPatch, tmp_path: Path, detection_config) -> Path:  # noqa: ANN001
    """Keep CLI runs from writing into the real api/reports/ directory."""

    def _fake_write(report) -> Path:  # noqa: ANN001
        path = tmp_path / f"{report.detector}.json"
        path.write_text("{}", encoding="utf-8")
        return path

    def _fake_load_detection_config(path=None):  # noqa: ANN001, ANN202
        return detection_config

    monkeypatch.setattr(cli, "write_report", _fake_write)
    monkeypatch.setattr(cli, "load_detection_config", _fake_load_detection_config, raising=False)
    return tmp_path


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
def test_cli_rejects_seed_flag(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as excinfo:
        cli.main(["evaluate", "--seed", "123"])

    captured = capsys.readouterr()
    assert excinfo.value.code == 2
    assert "unrecognized arguments" in captured.err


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
