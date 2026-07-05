"""Evaluation harness: generate cohorts, stream them, measure, report.

The harness owns the streaming contract — it feeds each detector one user's
days strictly in date order and never exposes a future day — and the JSON report
written to ``api/reports/`` (gitignored).
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from app.synthetic.config import SyntheticConfig
from app.synthetic.detector import Tier
from app.synthetic.metrics import (
    pct_users_ever_at_tier,
    summarize_time_to_detection,
    time_to_detection,
)
from app.synthetic.stub_detector import DETECTOR_NAME, ZScoreStubDetector
from app.synthetic.world import GeneratedUser, generate_cohorts

DEFAULT_REPORT_DIR = Path(__file__).resolve().parents[2] / "reports"


@dataclass(frozen=True)
class EvaluationReport:
    """Structured result of one evaluation run (also serialized to JSON)."""

    detector: str
    generated_at: str
    config_hash: str
    cohort_sizes: dict[str, int]
    metrics: dict[str, Any]
    config_snapshot: dict[str, Any] = field(repr=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "detector": self.detector,
            "generated_at": self.generated_at,
            "config_hash": self.config_hash,
            "cohort_sizes": self.cohort_sizes,
            "metrics": self.metrics,
            "config_snapshot": self.config_snapshot,
        }


def _stream_timeline(user: GeneratedUser, config: SyntheticConfig) -> list[Tier]:
    """Stream one user's days through a fresh stub, one day at a time."""

    detector = ZScoreStubDetector(config.stub_detector)
    detector.start_user()
    return [detector.observe_day(day).tier for day in user.days]


def run_evaluation(config: SyntheticConfig) -> EvaluationReport:
    """Generate cohorts, run the stub detector, and compute slice-1 metrics."""

    cohorts = generate_cohorts(config)

    stable_timelines = [_stream_timeline(u, config) for u in cohorts.stable]
    drift_detections: list[int | None] = []
    for user in cohorts.drift:
        timeline = _stream_timeline(user, config)
        onset = user.drift_onset_day if user.drift_onset_day is not None else 0
        drift_detections.append(time_to_detection(timeline, onset))

    metrics: dict[str, Any] = {
        "false_positive": {
            "stable_pct_users_ever_tier2": pct_users_ever_at_tier(stable_timelines, Tier.TIER_2),
            "stable_pct_users_ever_tier1_plus": pct_users_ever_at_tier(
                stable_timelines, Tier.TIER_1
            ),
        },
        "time_to_detection": summarize_time_to_detection(drift_detections),
    }

    return EvaluationReport(
        detector=DETECTOR_NAME,
        generated_at=datetime.now(UTC).isoformat(),
        config_hash=config.config_hash(),
        cohort_sizes={
            "stable": len(cohorts.stable),
            "drift": len(cohorts.drift),
        },
        metrics=metrics,
        config_snapshot=config.model_dump(mode="json"),
    )


def write_report(report: EvaluationReport, report_dir: Path = DEFAULT_REPORT_DIR) -> Path:
    """Write the report as JSON to ``report_dir`` and return the file path."""

    report_dir.mkdir(parents=True, exist_ok=True)
    stamp = report.generated_at.replace(":", "").replace("-", "").replace(".", "_")
    path = report_dir / f"eval_{report.detector}_{stamp}.json"
    path.write_text(json.dumps(report.to_dict(), indent=2, sort_keys=True), encoding="utf-8")
    return path


def format_console_table(report: EvaluationReport) -> str:
    """Render a compact human-readable summary of the run."""

    fp = report.metrics["false_positive"]
    ttd = report.metrics["time_to_detection"]
    median_days = ttd["median_days"]
    median_label = "n/a" if median_days is None else f"{median_days:.1f}"
    lines = [
        f"detector: {report.detector}",
        f"config_hash: {report.config_hash[:12]}",
        f"cohorts: stable={report.cohort_sizes['stable']} drift={report.cohort_sizes['drift']}",
        "",
        "false positive (stable cohort):",
        f"  users ever Tier 2      : {fp['stable_pct_users_ever_tier2']:.1f}%   (target 0)",
        f"  users ever Tier 1+     : {fp['stable_pct_users_ever_tier1_plus']:.1f}%",
        "",
        "time to detection (drift cohort):",
        f"  detected               : {ttd['detected_count']}/{ttd['cohort_size']}"
        f"  ({ttd['detection_rate_pct']:.1f}%)",
        f"  median days from onset : {median_label}",
        f"  detected within 42d    : {ttd['pct_detected_within_42d']:.1f}%",
    ]
    return "\n".join(lines)
