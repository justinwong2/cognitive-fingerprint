import textwrap
from pathlib import Path

import pytest
import yaml

from app.synthetic.config import (
    DEFAULT_CONFIG_PATH,
    ConfigError,
    SyntheticConfig,
    load_config,
)


@pytest.mark.synthetic
@pytest.mark.unit
def test_default_config_loads_through_pydantic() -> None:
    config = load_config()

    assert isinstance(config, SyntheticConfig)
    # keystroke(7) + mouse(7) + usage(4) == 18 metrics, per plan decision 3.
    assert config.metric_count == 18
    assert "keystroke" in config.feature_groups
    assert "mouse" in config.feature_groups
    assert "usage" in config.feature_groups
    assert config.stub_detector.baseline_usable_days == 21
    assert 0.0 <= config.latent_state.ar_coefficient < 1.0
    assert config.presence.weekday_rhythm_probability > 0.0
    assert config.outliers.probability > 0.0
    assert config.cohort.stable_users == 100
    assert config.cohort.drift_users == 50
    assert config.cohort.confound_users == 50
    assert config.cohort.duration_days == 180
    assert "master_seed" not in config.model_dump(mode="json")
    assert config.drift.onset_start_day <= config.drift.onset_end_day
    assert 42 <= config.drift.ramp_min_days <= config.drift.ramp_max_days <= 56


@pytest.mark.synthetic
@pytest.mark.unit
def test_default_config_constants_are_calibrated_and_source_tagged() -> None:
    raw = DEFAULT_CONFIG_PATH.read_text(encoding="utf-8")
    payload = yaml.safe_load(raw)
    config = load_config()

    assert "PLACEHOLDER" not in raw

    expected_metrics = {
        "keystroke": {
            "flight_time_median_ms",
            "flight_time_iqr_ms",
            "hold_time_median_ms",
            "hold_time_iqr_ms",
            "typing_speed_keys_per_min",
            "backspace_rate_per_100_keys",
            "pause_rate_per_100_keys",
        },
        "mouse": {
            "movement_speed_mean",
            "movement_speed_variability",
            "path_efficiency",
            "pause_count",
            "pause_duration_mean_ms",
            "click_rate_per_min",
            "movement_count",
        },
        "usage": {
            "active_minutes",
            "session_count",
            "session_length_mean_minutes",
            "routine_variability",
        },
    }
    assert {
        group: set(metrics) for group, metrics in payload["feature_groups"].items()
    } == expected_metrics

    for metric_names in expected_metrics.values():
        for metric_name in metric_names:
            comment_window = _preceding_comment_window(raw, metric_name)
            assert "# source_tag:" in comment_window
            assert "population mean" in comment_window
            assert "between-user" in comment_window
            assert "daily noise" in comment_window

    keystroke = config.feature_groups["keystroke"]
    assert 90.0 <= keystroke["flight_time_median_ms"].population_mean <= 220.0
    assert 25.0 <= keystroke["flight_time_iqr_ms"].population_mean <= 110.0
    assert 55.0 <= keystroke["hold_time_median_ms"].population_mean <= 140.0
    assert 100.0 <= keystroke["typing_speed_keys_per_min"].population_mean <= 260.0
    assert 0.0 <= keystroke["backspace_rate_per_100_keys"].population_mean <= 12.0
    assert 0.0 <= keystroke["pause_rate_per_100_keys"].population_mean <= 12.0

    mouse = config.feature_groups["mouse"]
    assert 200.0 <= mouse["movement_speed_mean"].population_mean <= 900.0
    assert 50.0 <= mouse["movement_speed_variability"].population_mean <= 350.0
    assert 0.55 <= mouse["path_efficiency"].population_mean <= 0.95
    assert mouse["path_efficiency"].daily_noise_sd <= 0.08
    assert mouse["pause_count"].population_mean > 0.0
    assert mouse["movement_count"].population_mean > mouse["pause_count"].population_mean

    usage = config.feature_groups["usage"]
    assert 30.0 <= usage["active_minutes"].population_mean <= 240.0
    assert 1.0 <= usage["session_count"].population_mean <= 12.0
    assert 5.0 <= usage["session_length_mean_minutes"].population_mean <= 60.0
    assert 0.0 <= usage["routine_variability"].population_mean <= 1.0


def _preceding_comment_window(raw: str, metric_name: str) -> str:
    lines = raw.splitlines()
    metric_line = next(i for i, line in enumerate(lines) if line.strip() == f"{metric_name}:")
    start = max(0, metric_line - 4)
    return "\n".join(lines[start:metric_line])


@pytest.mark.synthetic
@pytest.mark.unit
def test_config_hash_is_stable_and_content_addressed() -> None:
    config = load_config()

    assert config.config_hash() == load_config().config_hash()
    assert len(config.config_hash()) == 64


@pytest.mark.synthetic
@pytest.mark.unit
def test_default_config_path_points_at_packaged_yaml() -> None:
    assert DEFAULT_CONFIG_PATH.name == "default.yaml"
    assert DEFAULT_CONFIG_PATH.exists()


@pytest.mark.synthetic
@pytest.mark.unit
def test_invalid_config_fails_with_clear_error(tmp_path: Path) -> None:
    bad = tmp_path / "bad.yaml"
    bad.write_text(
        textwrap.dedent(
            """
            schema_version: "2026-07-04"
            master_seed: -1
            cohort:
              stable_users: 5
              drift_users: 3
              duration_days: 150
            drift:
              magnitude_sigma: 3.0
              onset_day: 90
              ramp_days: 42
            stub_detector:
              baseline_usable_days: 21
              rolling_window_days: 7
              tier1_threshold: 1.5
              tier1_sustain_days: 3
              tier2_threshold: 2.5
              tier2_sustain_days: 5
            feature_groups: {}
            """
        ),
        encoding="utf-8",
    )

    with pytest.raises(ConfigError) as excinfo:
        load_config(bad)

    message = str(excinfo.value)
    assert str(bad) in message
    assert "master_seed" in message


@pytest.mark.synthetic
@pytest.mark.unit
def test_missing_config_file_raises_config_error(tmp_path: Path) -> None:
    with pytest.raises(ConfigError):
        load_config(tmp_path / "does-not-exist.yaml")


@pytest.mark.synthetic
@pytest.mark.unit
def test_seed_is_not_settable_in_yaml(tmp_path: Path) -> None:
    payload = yaml.safe_load(DEFAULT_CONFIG_PATH.read_text(encoding="utf-8"))
    payload["master_seed"] = 123
    seeded = tmp_path / "seeded.yaml"
    seeded.write_text(yaml.safe_dump(payload), encoding="utf-8")

    with pytest.raises(ConfigError) as excinfo:
        load_config(seeded)

    assert "master_seed" in str(excinfo.value)
