"""Synthetic world generator and evaluation harness (Milestone 2).

This package builds synthetic cohorts of daily feature vectors and streams them
through a pluggable ``Detector`` protocol to measure false-positive rate and
time-to-detection. It exists to validate the *detector*, not to claim that real
cognitive decline looks like this (see ``docs`` / design-doc §14a).

Slice 1 is a deliberately thin tracer bullet: a crude generator, a naive
z-score stub detector, and a minimal metrics printout. Later slices deepen the
world model, injection, and metrics without changing these seams.
"""

from app.synthetic.config import ConfigError, SyntheticConfig, load_config

__all__ = ["ConfigError", "SyntheticConfig", "load_config"]
