"""Synthetic world generator and evaluation harness (Milestone 2).

This package builds synthetic cohorts of daily feature vectors and streams them
through the pluggable ``app.detection.types.Detector`` protocol to measure
false-positive rate and time-to-detection. It exists to validate the
*detector*, not to claim that real cognitive decline looks like this.

The naive z-score stub remains as a comparison reference while the M3 detector
deepens behind the same streaming seam.
"""

from app.synthetic.config import ConfigError, SyntheticConfig, load_config

__all__ = ["ConfigError", "SyntheticConfig", "load_config"]
