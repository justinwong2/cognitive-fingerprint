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
    # keystroke(7) + mouse(7) + usage(4) + linguistic(6) == 24 metrics (M3 rework B1).
    assert config.metric_count == 24
    assert "keystroke" in config.feature_groups
    assert "mouse" in config.feature_groups
    assert "usage" in config.feature_groups
    assert "linguistic" in config.feature_groups
    assert config.stub_detector.baseline_usable_days == 21
    assert set(config.latent_states) == {"global", "motor", "linguistic"}
    for process in config.latent_states.values():
        assert 0.0 <= process.ar_coefficient < 1.0
        assert process.innovation_sd > 0.0
    assert set(config.group_state_weights) == set(config.feature_groups)
    assert config.group_state_weights["usage"].domain is None
    assert config.group_state_weights["usage"].w_domain == 0.0
    assert config.group_state_weights["keystroke"].domain == "motor"
    assert config.group_state_weights["mouse"].domain == "motor"
    assert config.group_state_weights["linguistic"].domain == "linguistic"
    assert config.presence.weekday_rhythm_probability > 0.0
    assert config.outliers.probability > 0.0
    # Checkpoint 1 (2026-07-07): sizes make the Wilson upper-bound targets satisfiable.
    assert config.cohort.stable_users == 300
    assert config.cohort.drift_users == 100
    assert config.cohort.confound_users == 100
    assert config.cohort.duration_days == 180
    assert "master_seed" not in config.model_dump(mode="json")
    assert config.drift.onset_start_day <= config.drift.onset_end_day
    assert 42 <= config.drift.ramp_min_days <= config.drift.ramp_max_days <= 56
    # Spec-magnitude headline cohort (design doc 14a): ~1-1.5 sigma, not the
    # old blatant 5.0; drift is domain-structured and never loads global.
    assert config.drift.magnitude_sigma == 1.5
    assert set(config.drift.domain_loadings) == {"motor", "linguistic"}
    assert "global" not in config.drift.domain_loadings
    assert config.drift.domain_loadings["linguistic"] < config.drift.domain_loadings["motor"]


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
        "linguistic": {
            "idea_density_per_10_words",
            "mattr",
            "pronoun_noun_ratio",
            "mean_sentence_length_words",
            "self_correction_rate_per_100_words",
            "semantic_coherence_global",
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

    linguistic = config.feature_groups["linguistic"]
    assert 3.5 <= linguistic["idea_density_per_10_words"].population_mean <= 7.0
    assert 0.5 <= linguistic["mattr"].population_mean <= 0.9
    assert 0.1 <= linguistic["pronoun_noun_ratio"].population_mean <= 0.8
    assert 8.0 <= linguistic["mean_sentence_length_words"].population_mean <= 25.0
    assert 0.5 <= linguistic["self_correction_rate_per_100_words"].population_mean <= 6.0
    assert 0.5 <= linguistic["semantic_coherence_global"].population_mean <= 1.0
    # Linguistic loadings stay weaker than keystroke's strongest (Vizer & Sears:
    # linguistic-alone underperforms keystroke-alone).
    assert all(abs(m.state_loading) <= 0.60 for m in linguistic.values())
    # Declines: idea density, lexical richness, sentence length, coherence drop;
    # pronoun substitution and self-corrections rise.
    assert linguistic["idea_density_per_10_words"].state_loading < 0.0
    assert linguistic["mattr"].state_loading < 0.0
    assert linguistic["mean_sentence_length_words"].state_loading < 0.0
    assert linguistic["semantic_coherence_global"].state_loading < 0.0
    assert linguistic["pronoun_noun_ratio"].state_loading > 0.0
    assert linguistic["self_correction_rate_per_100_words"].state_loading > 0.0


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
