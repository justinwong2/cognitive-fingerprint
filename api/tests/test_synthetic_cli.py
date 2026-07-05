from pathlib import Path

import pytest

import app.synthetic.__main__ as cli


@pytest.fixture(autouse=True)
def report_into_tmp(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Path:
    """Keep CLI runs from writing into the real api/reports/ directory."""

    def _fake_write(report) -> Path:  # noqa: ANN001
        path = tmp_path / f"{report.detector}.json"
        path.write_text("{}", encoding="utf-8")
        return path

    monkeypatch.setattr(cli, "write_report", _fake_write)
    return tmp_path


@pytest.mark.synthetic
@pytest.mark.integration
def test_cli_evaluate_prints_table_and_report_path(capsys: pytest.CaptureFixture[str]) -> None:
    exit_code = cli.main(["evaluate"])

    out = capsys.readouterr().out
    assert exit_code == 0
    assert "stub-zscore-v0" in out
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
