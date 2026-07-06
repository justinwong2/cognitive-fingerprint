"""Monte-Carlo evaluation harness for the personal-baseline drift detector.

This is NOT a diagnostic-accuracy test. The product has no clinical ground truth and is
non-diagnostic by design. Instead we measure the engine as a *drift detector* against
synthetic cohorts where WE control the injected state, and report the metrics that matter
for a family-alert product:

  * False-alarm rate   - feed stable data, count spurious Tier 1 / Tier 2 escalations.
  * Sensitivity        - inject sustained multi-signal drift of known magnitude (in sigma
                         units), measure the fraction that reach Tier 2.
  * Detection latency  - days from drift onset to the first Tier 2 day.
  * Confound robustness - holiday (low-usage) dips and single-signal drift must NOT reach
                         Tier 2.

Unlike the unit tests and app/demo/synthetic.py, features here carry realistic per-day
variance, so baseline standard deviations are non-degenerate and z-scores are meaningful.

Run from the api/ directory:

    uv run python -m evaluation.detection_eval
    uv run python -m evaluation.detection_eval --users 500 --seed 7
"""

from __future__ import annotations

import argparse
import random
import statistics
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, timedelta

from app.detection.engine import DriftDetector
from app.detection.models import (
    DailyFeatureVector,
    DetectionResult,
    FeatureQuality,
    StoredDailyFeatureVector,
)

# Baseline mean and realistic day-to-day standard deviation per feature. The coefficient of
# variation (std/mean) sits around 5-20%, i.e. ordinary healthy fluctuation. Drift is later
# expressed in units of these standard deviations, so a "2.0 sigma" drift is directly
# comparable to the engine's GROUP_DRIFT_Z threshold.
FEATURES: dict[str, dict[str, tuple[float, float]]] = {
    "keystroke": {
        "flight_time_median_ms": (120.0, 9.0),
        "typing_speed_keys_per_min": (180.0, 14.0),
    },
    "linguistic": {
        "idea_density": (0.42, 0.03),
        "semantic_coherence": (0.76, 0.03),
    },
    "mouse": {
        "movement_speed_mean": (420.0, 32.0),
        "path_efficiency": (0.74, 0.04),
    },
    "usage": {
        "active_minutes": (96.0, 14.0),
        "session_count": (4.0, 0.8),
    },
}

COGNITIVE_GROUPS = ("keystroke", "linguistic", "mouse")
LOW_USAGE_ACTIVE_MINUTES = 4.0  # below engine MIN_ACTIVE_MINUTES (10.0) => treated as missing
START = date(2026, 1, 1)


@dataclass
class DayPlan:
    """One synthetic day: which groups drift (in sigma) and whether usage is suppressed."""

    drift_sigma: float = 0.0
    drift_groups: tuple[str, ...] = ()
    low_usage: bool = False


def _sample_day(rng: random.Random, day: date, plan: DayPlan) -> DailyFeatureVector:
    groups: dict[str, dict[str, float]] = {}
    for group, feats in FEATURES.items():
        groups[group] = {}
        drifts = plan.drift_sigma if group in plan.drift_groups else 0.0
        for name, (mean, std) in feats.items():
            shifted_mean = mean + drifts * std
            groups[group][name] = rng.gauss(shifted_mean, std)
    if plan.low_usage:
        groups["usage"]["active_minutes"] = rng.gauss(LOW_USAGE_ACTIVE_MINUTES, 1.0)
    return DailyFeatureVector(
        user_id="usr_eval",
        device_id="dev_eval",
        date=day,
        schema_version="2026-07-04",
        feature_groups=groups,
        quality=FeatureQuality(usable_day=True, session_count=4, source="synthetic_eval"),
    )


def _run_user(rng: random.Random, plans: Sequence[DayPlan]) -> list[DetectionResult]:
    """Thread the real detector across a day sequence exactly like ingestion does."""
    detector = DriftDetector()
    history: list[StoredDailyFeatureVector] = []
    baseline = None
    results: list[DetectionResult] = []
    for offset, plan in enumerate(plans):
        payload = _sample_day(rng, START + timedelta(days=offset), plan)
        result, baseline = detector.evaluate(payload=payload, history=history, baseline=baseline)
        history.append(StoredDailyFeatureVector(**payload.model_dump()))
        results.append(result)
    return results


# --------------------------------------------------------------------------------------
# Day-plan builders per scenario
# --------------------------------------------------------------------------------------

BASELINE_DAYS = 21
SETTLE_DAYS = 7  # stable days after the baseline forms, before anything is injected


def _stable_plan(observe_days: int) -> list[DayPlan]:
    return [DayPlan() for _ in range(BASELINE_DAYS + observe_days)]


def _drift_plan(
    drift_sigma: float, drift_groups: tuple[str, ...], drift_days: int
) -> list[DayPlan]:
    prefix = [DayPlan() for _ in range(BASELINE_DAYS + SETTLE_DAYS)]
    drift = [DayPlan(drift_sigma=drift_sigma, drift_groups=drift_groups) for _ in range(drift_days)]
    return prefix + drift


def _holiday_plan(dip_days: int, recovery_days: int) -> list[DayPlan]:
    prefix = [DayPlan() for _ in range(BASELINE_DAYS + SETTLE_DAYS)]
    dip = [DayPlan(low_usage=True) for _ in range(dip_days)]
    recovery = [DayPlan() for _ in range(recovery_days)]
    return prefix + dip + recovery


# --------------------------------------------------------------------------------------
# Metrics
# --------------------------------------------------------------------------------------


def _tier_counts(results: Iterable[DetectionResult]) -> dict[str, int]:
    counts = {"tier_0": 0, "tier_1": 0, "tier_2": 0}
    for result in results:
        counts[result.alert_tier] += 1
    return counts


@dataclass
class ScenarioReport:
    name: str
    users: int
    pct_users_ever_tier1: float
    pct_users_ever_tier2: float
    tier2_user_days_per_1000: float
    median_latency_days: float | None
    mean_final_composite: float

    def render(self) -> str:
        latency = "n/a" if self.median_latency_days is None else f"{self.median_latency_days:.1f}"
        return (
            f"{self.name:<34} "
            f"users={self.users:<4} "
            f"ever_T1={self.pct_users_ever_tier1:5.1f}%  "
            f"ever_T2={self.pct_users_ever_tier2:5.1f}%  "
            f"T2/1000d={self.tier2_user_days_per_1000:6.2f}  "
            f"latency={latency:>4}  "
            f"final_dev={self.mean_final_composite:5.2f}"
        )


def _evaluate(
    name: str,
    rng: random.Random,
    users: int,
    plans: Sequence[DayPlan],
    observe_from: int,
    onset: int | None,
) -> ScenarioReport:
    ever_t1 = ever_t2 = 0
    tier2_days = 0
    observed_days = 0
    latencies: list[int] = []
    final_composites: list[float] = []

    for _ in range(users):
        results = _run_user(rng, plans)
        window = results[observe_from:]
        counts = _tier_counts(window)
        observed_days += len(window)
        tier2_days += counts["tier_2"]
        if counts["tier_1"] or counts["tier_2"]:
            ever_t1 += 1
        if counts["tier_2"]:
            ever_t2 += 1
            if onset is not None:
                first_t2 = next(
                    i for i, r in enumerate(results) if r.alert_tier == "tier_2" and i >= onset
                )
                latencies.append(first_t2 - onset + 1)
        final_composites.append(results[-1].composite_deviation)

    return ScenarioReport(
        name=name,
        users=users,
        pct_users_ever_tier1=100.0 * ever_t1 / users,
        pct_users_ever_tier2=100.0 * ever_t2 / users,
        tier2_user_days_per_1000=1000.0 * tier2_days / observed_days if observed_days else 0.0,
        median_latency_days=statistics.median(latencies) if latencies else None,
        mean_final_composite=statistics.fmean(final_composites),
    )


def run(users: int, seed: int) -> list[ScenarioReport]:
    rng = random.Random(seed)
    reports: list[ScenarioReport] = []

    # 1. Specificity: stable data only. Ideal is ~0% Tier 2.
    reports.append(
        _evaluate(
            "stable (false-alarm rate)",
            rng,
            users,
            _stable_plan(observe_days=60),
            observe_from=BASELINE_DAYS,
            onset=None,
        )
    )

    # 2. Sensitivity + latency: sustained 3-group drift, swept over magnitude.
    onset = BASELINE_DAYS + SETTLE_DAYS
    for sigma in (1.0, 1.5, 2.0, 3.0, 4.0):
        reports.append(
            _evaluate(
                f"drift 3-group @ {sigma:.1f} sigma",
                rng,
                users,
                _drift_plan(sigma, COGNITIVE_GROUPS, drift_days=14),
                observe_from=onset,
                onset=onset,
            )
        )

    # 3. Confound: single-signal drift (strong) must not reach Tier 2 (needs >= 2 groups).
    reports.append(
        _evaluate(
            "single-signal drift @ 4.0 sigma",
            rng,
            users,
            _drift_plan(4.0, ("keystroke",), drift_days=14),
            observe_from=onset,
            onset=onset,
        )
    )

    # 4. Confound: holiday / low-usage dip must not escalate.
    reports.append(
        _evaluate(
            "holiday dip (low usage)",
            rng,
            users,
            _holiday_plan(dip_days=8, recovery_days=7),
            observe_from=onset,
            onset=onset,
        )
    )

    return reports


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--users", type=int, default=300, help="synthetic users per scenario")
    parser.add_argument("--seed", type=int, default=42, help="RNG seed for reproducibility")
    args = parser.parse_args()

    reports = run(users=args.users, seed=args.seed)

    print(f"\nDrift detector evaluation  (users/scenario={args.users}, seed={args.seed})")
    print("=" * 108)
    print(
        "Legend: ever_T1/T2 = % users reaching that tier in window; T2/1000d = Tier 2 user-days "
        "per 1000; latency = median days drift->T2."
    )
    print("-" * 108)
    for report in reports:
        print(report.render())
    print("=" * 108)


if __name__ == "__main__":
    main()
