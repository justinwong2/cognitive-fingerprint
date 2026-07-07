from pathlib import Path

import pytest
from pydantic import ValidationError

from app.detection.config import ConfigError, DetectionConfig, load_detection_config


@pytest.mark.detection
@pytest.mark.unit
def test_detection_config_hash_is_stable_and_content_addressed(
    detection_config: DetectionConfig,
) -> None:
    same_config = DetectionConfig.model_validate(detection_config.model_dump(mode="json"))

    assert detection_config.config_hash() == same_config.config_hash()
    assert len(detection_config.config_hash()) == 64


@pytest.mark.detection
@pytest.mark.unit
def test_packaged_detection_config_covers_all_four_groups() -> None:
    """The shipped detection.yaml must match the 24-metric synthetic world
    (M3 rework B3): linguistic is eligible for Tier 2, usage is not."""

    config = load_detection_config()

    assert len(config.metrics) == 24
    groups = {metric.group for metric in config.metrics}
    assert groups == {"keystroke", "mouse", "usage", "linguistic"}
    assert config.feature_groups["linguistic"].counts_toward_multisignal is True
    assert config.feature_groups["usage"].counts_toward_multisignal is False
    linguistic_rows = [m for m in config.metrics if m.group == "linguistic"]
    assert {m.metric for m in linguistic_rows} == {
        "idea_density_per_10_words",
        "mattr",
        "pronoun_noun_ratio",
        "mean_sentence_length_words",
        "self_correction_rate_per_100_words",
        "semantic_coherence_global",
    }


@pytest.mark.detection
@pytest.mark.unit
def test_detection_config_rejects_duplicate_metric_rows() -> None:
    payload = {
        "schema_version": "2026-07-06",
        "baseline": {
            "baseline_usable_days": 21,
            "sd_floor": 0.001,
            "covariance_shrinkage": 0.5,
        },
        "cusum": {
            "allowance_k": 0.5,
            "h_feature": 4.0,
            "h_composite": 6.0,
        },
        "tiers": {
            "group_alarm_min_metrics": 2,
            "tier1_sustain_days": 3,
            "tier2_min_groups": 2,
            "tier2_sustain_days": 5,
        },
        "recovery": {
            "recovery_band": 0.5,
            "recovery_days": 7,
        },
        "feature_groups": {
            "keystroke": {"counts_toward_multisignal": True},
        },
        "metrics": [
            {
                "group": "keystroke",
                "metric": "flight_time_median_ms",
                "direction": "higher_worse",
                "source_tag": "researched",
            },
            {
                "group": "keystroke",
                "metric": "flight_time_median_ms",
                "direction": "higher_worse",
                "source_tag": "researched",
            },
        ],
    }

    with pytest.raises(ValidationError, match="Duplicate detection metric"):
        DetectionConfig.model_validate(payload)


@pytest.mark.detection
@pytest.mark.unit
def test_detection_config_enforces_covariance_shrinkage_lower_bound(
    detection_config: DetectionConfig,
) -> None:
    payload = detection_config.model_dump(mode="json")
    assert isinstance(payload["baseline"], dict)
    payload["baseline"]["covariance_shrinkage"] = 0.05

    with pytest.raises(ValidationError, match="greater than or equal to 0.1"):
        DetectionConfig.model_validate(payload)


@pytest.mark.detection
@pytest.mark.unit
def test_invalid_detection_config_file_fails_with_clear_error(tmp_path: Path) -> None:
    invalid_config = tmp_path / "detection.yaml"
    invalid_config.write_text(
        """
schema_version: "2026-07-06"
baseline:
  baseline_usable_days: 0
  sd_floor: 0.001
  covariance_shrinkage: 0.5
cusum:
  allowance_k: 0.5
  h_feature: 4.0
  h_composite: 6.0
tiers:
  group_alarm_min_metrics: 2
  tier1_sustain_days: 3
  tier2_min_groups: 2
  tier2_sustain_days: 5
recovery:
  recovery_band: 0.5
  recovery_days: 7
feature_groups: {}
metrics: []
""",
        encoding="utf-8",
    )

    with pytest.raises(ConfigError, match="Detection config .* is invalid"):
        load_detection_config(invalid_config)
