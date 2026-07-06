"""Personal-baseline drift detection package."""

from app.detection.config import ConfigError, DetectionConfig, load_detection_config
from app.detection.cusum import CusumAccumulator
from app.detection.detector import DriftDetector
from app.detection.tiers import TierStateMachine, TierUpdate
from app.detection.types import DetectionEpisode, DetectionResult, Detector, Tier, TierState

__all__ = [
    "ConfigError",
    "CusumAccumulator",
    "DetectionConfig",
    "DetectionEpisode",
    "DetectionResult",
    "Detector",
    "DriftDetector",
    "Tier",
    "TierState",
    "TierStateMachine",
    "TierUpdate",
    "load_detection_config",
]
