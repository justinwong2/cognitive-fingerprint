"""Evaluation harness: generate cohorts, stream them, measure, report.

The harness owns the streaming contract — it feeds each detector one user's
days strictly in date order and never exposes a future day — and the JSON report
written to ``api/reports/`` (gitignored).
"""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any, Literal

from app.detection.config import DetectionConfig, load_detection_config
from app.detection.detector import DETECTOR_NAME as DRIFT_DETECTOR_NAME
from app.detection.detector import DriftDetector
from app.detection.detector_v2 import DETECTOR_NAME as DRIFT_V2_DETECTOR_NAME
from app.detection.detector_v2 import DriftDetectorV2
from app.detection.types import Detector, Tier
from app.synthetic.config import SyntheticConfig
from app.synthetic.metrics import (
    SweepPoint,
    count_users_ever_at_tier,
    derive_minimum_detectable_drift,
    pct_user_weeks_at_or_above_tier,
    pct_users_ever_at_tier,
    summarize_time_to_detection,
    wilson_interval,
)
from app.synthetic.oracle_detector import DETECTOR_NAME as ORACLE_DETECTOR_NAME
from app.synthetic.oracle_detector import OracleDetector
from app.synthetic.stub_detector import DETECTOR_NAME as STUB_DETECTOR_NAME
from app.synthetic.stub_detector import ZScoreStubDetector
from app.synthetic.world import GeneratedUser, generate_cohorts

DEFAULT_REPORT_DIR = Path(__file__).resolve().parents[2] / "reports"
EvaluationProfile = Literal["tune", "report"]
DetectorChoice = Literal["drift", "drift-v2", "stub", "oracle"]
# Factories receive the generated user so eval-only detectors (the oracle) can
# see per-user ground truth; real detectors must ignore the argument.
DetectorFactory = Callable[[GeneratedUser], Detector]
PROFILE_MASTER_SEEDS: dict[EvaluationProfile, int] = {"tune": 0, "report": 10000}
MDD_SWEEP_MAGNITUDES = (0.5, 0.75, 1.0, 1.25, 1.5, 2.0)
MDD_WITHIN_DAYS = 56
MDD_THRESHOLD_PCT = 80.0


def profile_master_seed(profile: EvaluationProfile) -> int:
    """Return the code-owned master seed for a tune/report profile."""

    return PROFILE_MASTER_SEEDS[profile]


@dataclass(frozen=True)
class EvaluationReport:
    """Structured result of one evaluation run (also serialized to JSON)."""

    detector: str
    profile: EvaluationProfile
    generated_at: str
    config_hash: str
    world_config_hash: str
    detection_config_hash: str | None
    cohort_sizes: dict[str, int]
    metrics: dict[str, Any]
    config_snapshot: dict[str, Any] = field(repr=False)
    applied_overrides: list[dict[str, Any]] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "detector": self.detector,
            "profile": self.profile,
            "generated_at": self.generated_at,
            "config_hash": self.config_hash,
            "world_config_hash": self.world_config_hash,
            "detection_config_hash": self.detection_config_hash,
            "cohort_sizes": self.cohort_sizes,
            "metrics": self.metrics,
            "config_snapshot": self.config_snapshot,
            "applied_overrides": self.applied_overrides,
        }


def _build_detector_factory(
    config: SyntheticConfig,
    *,
    detector: DetectorChoice,
    detection_config: DetectionConfig | None,
) -> tuple[str, str | None, DetectorFactory]:
    if detector == "stub":
        return (
            STUB_DETECTOR_NAME,
            None,
            lambda _user: ZScoreStubDetector(config.stub_detector),
        )
    if detector == "oracle":
        return (
            ORACLE_DETECTOR_NAME,
            None,
            lambda user: OracleDetector(user, config),
        )

    resolved_detection_config = (
        detection_config if detection_config is not None else load_detection_config()
    )
    if detector == "drift-v2":
        return (
            DRIFT_V2_DETECTOR_NAME,
            resolved_detection_config.config_hash(),
            lambda _user: DriftDetectorV2(resolved_detection_config),
        )
    return (
        DRIFT_DETECTOR_NAME,
        resolved_detection_config.config_hash(),
        lambda _user: DriftDetector(resolved_detection_config),
    )


def _stream_timeline(
    user: GeneratedUser, detector_factory: DetectorFactory
) -> list[tuple[date, Tier]]:
    """Stream one user's days through a fresh detector, one day at a time."""

    detector = detector_factory(user)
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


def _summarize_false_positive(timelines: list[list[tuple[date, Tier]]]) -> dict[str, Any]:
    tier_only = [_tiers(timeline) for timeline in timelines]
    ever_tier2_count, cohort_size = count_users_ever_at_tier(tier_only, Tier.TIER_2)
    return {
        "cohort_size": cohort_size,
        "users_ever_tier2_count": ever_tier2_count,
        "pct_users_ever_tier2": pct_users_ever_at_tier(tier_only, Tier.TIER_2),
        "pct_users_ever_tier2_ci95": list(wilson_interval(ever_tier2_count, cohort_size)),
        "pct_user_weeks_tier1_plus": pct_user_weeks_at_or_above_tier(
            timelines,
            Tier.TIER_1,
        ),
    }


def _summarize_drift_users(
    users: list[GeneratedUser],
    detector_factory: DetectorFactory,
    *,
    within_days: int,
) -> dict[str, Any]:
    detections: list[int | None] = []
    for user in users:
        timeline = _stream_timeline(user, detector_factory)
        if user.drift_onset_date is None:
            detections.append(None)
        else:
            detections.append(_time_to_detection_by_date(timeline, user.drift_onset_date))
    return summarize_time_to_detection(detections, within_days=within_days)


def _drift_only_config(config: SyntheticConfig, magnitude_sigma: float) -> SyntheticConfig:
    return config.model_copy(
        update={
            "cohort": config.cohort.model_copy(
                update={
                    "stable_users": 0,
                    "confound_users": 0,
                }
            ),
            "drift": config.drift.model_copy(update={"magnitude_sigma": magnitude_sigma}),
        }
    )


def _run_mdd_sweep(
    config: SyntheticConfig,
    *,
    master_seed: int,
    detector: DetectorChoice,
    detection_config: DetectionConfig | None,
) -> dict[str, Any]:
    sweep: list[SweepPoint] = []
    for magnitude in MDD_SWEEP_MAGNITUDES:
        sweep_config = _drift_only_config(config, magnitude)
        _, _, detector_factory = _build_detector_factory(
            sweep_config,
            detector=detector,
            detection_config=detection_config,
        )
        cohorts = generate_cohorts(sweep_config, master_seed=master_seed)
        summary = _summarize_drift_users(
            cohorts.drift,
            detector_factory,
            within_days=MDD_WITHIN_DAYS,
        )
        rate = summary[f"pct_detected_within_{MDD_WITHIN_DAYS}d"]
        assert isinstance(rate, float)
        sweep.append(
            {
                "magnitude_sigma": magnitude,
                "detection_rate_pct": rate,
                "detected_within_count": summary[f"detected_within_{MDD_WITHIN_DAYS}d_count"],
                "cohort_size": summary["cohort_size"],
                "detection_rate_ci95_pct": summary[f"pct_detected_within_{MDD_WITHIN_DAYS}d_ci95"],
            }
        )

    return {
        "within_days": MDD_WITHIN_DAYS,
        "threshold_pct": MDD_THRESHOLD_PCT,
        "sweep": sweep,
        "mdd_sigma": derive_minimum_detectable_drift(
            sweep,
            threshold_pct=MDD_THRESHOLD_PCT,
        ),
    }


def run_evaluation(
    config: SyntheticConfig,
    *,
    profile: EvaluationProfile = "tune",
    detector: DetectorChoice = "drift",
    detection_config: DetectionConfig | None = None,
    applied_overrides: list[dict[str, Any]] | None = None,
) -> EvaluationReport:
    """Generate cohorts, run the selected detector, and compute slice-4 metrics."""

    if detector == "oracle" and profile == "report":
        raise ValueError(
            "The oracle bound is tune-side analysis tooling and never runs on "
            "the report profile (plan task A2 anti-leakage guard)."
        )

    master_seed = profile_master_seed(profile)
    detector_name, detection_config_hash, detector_factory = _build_detector_factory(
        config,
        detector=detector,
        detection_config=detection_config,
    )
    cohorts = generate_cohorts(config, master_seed=master_seed)

    stable_timelines = [_stream_timeline(user, detector_factory) for user in cohorts.stable]
    confound_timelines = [_stream_timeline(user, detector_factory) for user in cohorts.confound]
    drift_summary = _summarize_drift_users(cohorts.drift, detector_factory, within_days=42)
    stable_summary = _summarize_false_positive(stable_timelines)
    confound_summary = _summarize_false_positive(confound_timelines)
    mdd_summary = _run_mdd_sweep(
        config,
        master_seed=master_seed,
        detector=detector,
        detection_config=detection_config,
    )

    metrics: dict[str, Any] = {
        "false_positive": {
            "stable_cohort_size": stable_summary["cohort_size"],
            "stable_users_ever_tier2_count": stable_summary["users_ever_tier2_count"],
            "stable_pct_users_ever_tier2": stable_summary["pct_users_ever_tier2"],
            "stable_pct_users_ever_tier2_ci95": stable_summary["pct_users_ever_tier2_ci95"],
            "stable_pct_user_weeks_tier1_plus": stable_summary["pct_user_weeks_tier1_plus"],
            "confound_cohort_size": confound_summary["cohort_size"],
            "confound_users_ever_tier2_count": confound_summary["users_ever_tier2_count"],
            "confound_pct_users_ever_tier2": confound_summary["pct_users_ever_tier2"],
            "confound_pct_users_ever_tier2_ci95": confound_summary["pct_users_ever_tier2_ci95"],
            "confound_pct_user_weeks_tier1_plus": confound_summary["pct_user_weeks_tier1_plus"],
        },
        "time_to_detection": drift_summary,
        "minimum_detectable_drift": mdd_summary,
        "per_cohort": {
            "stable": stable_summary,
            "drift": {"time_to_detection": drift_summary},
            "confound": confound_summary,
        },
    }
    world_config_hash = config.config_hash()

    return EvaluationReport(
        detector=detector_name,
        profile=profile,
        generated_at=datetime.now(UTC).isoformat(),
        config_hash=world_config_hash,
        world_config_hash=world_config_hash,
        detection_config_hash=detection_config_hash,
        cohort_sizes={
            "stable": len(cohorts.stable),
            "drift": len(cohorts.drift),
            "confound": len(cohorts.confound),
        },
        metrics=metrics,
        config_snapshot=config.model_dump(mode="json"),
        applied_overrides=applied_overrides or [],
    )


def write_report(report: EvaluationReport, report_dir: Path = DEFAULT_REPORT_DIR) -> Path:
    """Write the report as JSON to ``report_dir`` and return the file path."""

    report_dir.mkdir(parents=True, exist_ok=True)
    stamp = report.generated_at.replace(":", "").replace("-", "").replace(".", "_")
    path = report_dir / f"eval_{report.profile}_{report.detector}_{stamp}.json"
    path.write_text(json.dumps(report.to_dict(), indent=2, sort_keys=True), encoding="utf-8")
    return path


def _format_optional_days(value: object) -> str:
    if value is None:
        return "n/a"
    assert isinstance(value, int | float)
    return f"{value:.1f}"


def _format_ci(bounds: object) -> str:
    assert isinstance(bounds, list | tuple) and len(bounds) == 2
    lo, hi = bounds
    return f"CI95 {lo:.1f}-{hi:.1f}%"


def format_console_table(report: EvaluationReport) -> str:
    """Render a compact human-readable summary of the run."""

    fp = report.metrics["false_positive"]
    ttd = report.metrics["time_to_detection"]
    mdd = report.metrics["minimum_detectable_drift"]
    mdd_sigma = mdd["mdd_sigma"]
    mdd_label = "n/a" if mdd_sigma is None else f"{mdd_sigma:.2f} sigma"
    stable_tier2 = (
        f"{fp['stable_users_ever_tier2_count']}/{fp['stable_cohort_size']}"
        f" ({fp['stable_pct_users_ever_tier2']:.1f}%, "
        f"{_format_ci(fp['stable_pct_users_ever_tier2_ci95'])})"
    )
    confound_tier2 = (
        f"{fp['confound_users_ever_tier2_count']}/{fp['confound_cohort_size']}"
        f" ({fp['confound_pct_users_ever_tier2']:.1f}%, "
        f"{_format_ci(fp['confound_pct_users_ever_tier2_ci95'])})"
    )
    lines = [
        f"detector: {report.detector}",
        f"profile: {report.profile}",
        f"world_config_hash: {report.world_config_hash[:12]}",
        "detection_config_hash: "
        f"{report.detection_config_hash[:12] if report.detection_config_hash else 'n/a'}",
        "cohorts: "
        f"stable={report.cohort_sizes['stable']} "
        f"drift={report.cohort_sizes['drift']} "
        f"confound={report.cohort_sizes['confound']}",
        "",
        "false positive (stable cohort):",
        f"  users ever Tier 2      : {stable_tier2}   (target: upper 95% bound < 3%)",
        f"  user-weeks Tier 1+     : {fp['stable_pct_user_weeks_tier1_plus']:.1f}%   (target <5)",
        "",
        "false positive (confound cohort):",
        f"  users ever Tier 2      : {confound_tier2}   (target: upper 95% bound < 6%)",
        f"  user-weeks Tier 1+     : {fp['confound_pct_user_weeks_tier1_plus']:.1f}%",
        "",
        "time to detection (drift cohort):",
        f"  detected               : {ttd['detected_count']}/{ttd['cohort_size']}"
        f"  ({ttd['detection_rate_pct']:.1f}%, {_format_ci(ttd['detection_rate_ci95_pct'])})",
        f"  median days from onset : {_format_optional_days(ttd['median_days'])}",
        f"  p90 days from onset    : {_format_optional_days(ttd['p90_days'])}",
        f"  detected within 42d    : {ttd['detected_within_42d_count']}/{ttd['cohort_size']}"
        f"  ({ttd['pct_detected_within_42d']:.1f}%, "
        f"{_format_ci(ttd['pct_detected_within_42d_ci95'])})",
        "",
        "minimum detectable drift:",
        f"  detected within {mdd['within_days']}d, threshold {mdd['threshold_pct']:.0f}%",
    ]
    lines.extend(
        f"  {point['magnitude_sigma']:.2f} sigma              : "
        f"{point['detected_within_count']}/{point['cohort_size']}"
        f" ({point['detection_rate_pct']:.1f}%, {_format_ci(point['detection_rate_ci95_pct'])})"
        for point in mdd["sweep"]
    )
    lines.append(f"  MDD                    : {mdd_label}")
    return "\n".join(lines)
