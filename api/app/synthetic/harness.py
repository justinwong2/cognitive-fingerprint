"""Evaluation harness: generate cohorts, stream them, measure, report.

The harness owns the streaming contract — it feeds each detector one user's
days strictly in date order and never exposes a future day — and the JSON report
written to ``api/reports/`` (gitignored).
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

from app.synthetic.config import SyntheticConfig
from app.synthetic.detector import Tier
from app.synthetic.metrics import (
    pct_users_ever_at_tier,
    summarize_time_to_detection,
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


def _stream_timeline(user: GeneratedUser, config: SyntheticConfig) -> list[tuple[date, Tier]]:
    """Stream one user's days through a fresh stub, one day at a time."""

    detector = ZScoreStubDetector(config.stub_detector)
    detector.start_user()
    return [(day.date, detector.observe_day(day).tier) for day in user.days]


def _tiers(timeline: list[tuple[date, Tier]]) -> list[Tier]:
    return [tier for _, tier in timeline]


def _time_to_detection_by_date(
    timeline: list[tuple[date, Tier]],
    onset_date: date,
) -> int | None:
    for observed_date, tier in timeline:
        if observed_date >= onset_date and tier >= Tier.TIER_2:
            return (observed_date - onset_date).days
    return None


def run_evaluation(config: SyntheticConfig) -> EvaluationReport:
    """Generate cohorts, run the stub detector, and compute slice-1 metrics."""

    cohorts = generate_cohorts(config)

    stable_timelines = [_tiers(_stream_timeline(u, config)) for u in cohorts.stable]
    confound_timelines = [_tiers(_stream_timeline(u, config)) for u in cohorts.confound]
    drift_detections: list[int | None] = []
    for user in cohorts.drift:
        timeline = _stream_timeline(user, config)
        if user.drift_onset_date is None:
            drift_detections.append(None)
        else:
            drift_detections.append(_time_to_detection_by_date(timeline, user.drift_onset_date))

    drift_summary = summarize_time_to_detection(drift_detections)
    stable_summary = {
        "pct_users_ever_tier2": pct_users_ever_at_tier(stable_timelines, Tier.TIER_2),
        "pct_users_ever_tier1_plus": pct_users_ever_at_tier(stable_timelines, Tier.TIER_1),
    }
    confound_summary = {
        "pct_users_ever_tier2": pct_users_ever_at_tier(confound_timelines, Tier.TIER_2),
        "pct_users_ever_tier1_plus": pct_users_ever_at_tier(confound_timelines, Tier.TIER_1),
    }

    metrics: dict[str, Any] = {
        "false_positive": {
            "stable_pct_users_ever_tier2": stable_summary["pct_users_ever_tier2"],
            "stable_pct_users_ever_tier1_plus": stable_summary["pct_users_ever_tier1_plus"],
            "confound_pct_users_ever_tier2": confound_summary["pct_users_ever_tier2"],
            "confound_pct_users_ever_tier1_plus": confound_summary["pct_users_ever_tier1_plus"],
        },
        "time_to_detection": drift_summary,
        "per_cohort": {
            "stable": stable_summary,
            "drift": {"time_to_detection": drift_summary},
            "confound": confound_summary,
        },
    }

    return EvaluationReport(
        detector=DETECTOR_NAME,
        generated_at=datetime.now(UTC).isoformat(),
        config_hash=config.config_hash(),
        cohort_sizes={
            "stable": len(cohorts.stable),
            "drift": len(cohorts.drift),
            "confound": len(cohorts.confound),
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
        "cohorts: "
        f"stable={report.cohort_sizes['stable']} "
        f"drift={report.cohort_sizes['drift']} "
        f"confound={report.cohort_sizes['confound']}",
        "",
        "false positive (stable cohort):",
        f"  users ever Tier 2      : {fp['stable_pct_users_ever_tier2']:.1f}%   (target 0)",
        f"  users ever Tier 1+     : {fp['stable_pct_users_ever_tier1_plus']:.1f}%",
        "",
        "false positive (confound cohort):",
        f"  users ever Tier 2      : {fp['confound_pct_users_ever_tier2']:.1f}%",
        f"  users ever Tier 1+     : {fp['confound_pct_users_ever_tier1_plus']:.1f}%",
        "",
        "time to detection (drift cohort):",
        f"  detected               : {ttd['detected_count']}/{ttd['cohort_size']}"
        f"  ({ttd['detection_rate_pct']:.1f}%)",
        f"  median days from onset : {median_label}",
        f"  detected within 42d    : {ttd['pct_detected_within_42d']:.1f}%",
    ]
    return "\n".join(lines)
