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
