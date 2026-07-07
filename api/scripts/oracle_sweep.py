"""Sweep the oracle bound's CUSUM thresholds on the tune profile (task A2).

The oracle (``app/synthetic/oracle_detector.py``) is a whitened one-sided CUSUM
on the true hidden state's AR(1) innovations. Its only free parameters are the
CUSUM allowance ``k`` and decision interval ``h``. This script grid-searches
them against the stable-cohort false-positive budget and reports best-possible
detection curves per drift magnitude — the world's detectability ceiling.

Tune profile only, by construction: the oracle refuses the report profile.
Cohorts are generated once and reused across the grid, so combo differences are
attributable to thresholds alone.

Usage (from ``api/``):

    uv run python scripts/oracle_sweep.py
"""

from __future__ import annotations

import argparse
from typing import Any

from app.detection.types import Tier
from app.synthetic.config import SyntheticConfig, load_config
from app.synthetic.harness import (
    MDD_SWEEP_MAGNITUDES,
    _drift_only_config,
    _stream_timeline,
    _tiers,
    _time_to_detection_by_date,
    profile_master_seed,
)
from app.synthetic.metrics import (
    count_users_ever_at_tier,
    summarize_time_to_detection,
    wilson_interval,
)
from app.synthetic.oracle_detector import OracleDetector
from app.synthetic.world import GeneratedUser, generate_cohorts

ALLOWANCE_K_GRID = (0.0, 0.1, 0.15, 0.25, 0.5)
DECISION_H_GRID = (2.0, 4.0, 6.0, 8.0, 12.0, 16.0, 24.0, 32.0)
DECISION_RULES = ("matched_filter", "all_domains")

# FP budget: match the sweep gates used for real detectors (scripts/sweep.py).
MAX_STABLE_EVER_TIER2_PCT = 2.0
MAX_CONFOUND_EVER_TIER2_PCT = 6.0


def _oracle_factory(config: SyntheticConfig, k: float, h: float, rule: str):
    return lambda user: OracleDetector(
        user,
        config,
        allowance_k=k,
        decision_h=h,
        decision_rule=rule,  # type: ignore[arg-type]
    )


def _detections(
    users: list[GeneratedUser],
    factory,
) -> list[int | None]:
    out: list[int | None] = []
    for user in users:
        timeline = _stream_timeline(user, factory)
        if user.drift_onset_date is None:
            out.append(None)
        else:
            out.append(_time_to_detection_by_date(timeline, user.drift_onset_date))
    return out


def _ever_tier2(users: list[GeneratedUser], factory) -> tuple[int, int]:
    timelines = [_tiers(_stream_timeline(user, factory)) for user in users]
    return count_users_ever_at_tier(timelines, Tier.TIER_2)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--spec-magnitude",
        type=float,
        default=1.5,
        help="Drift magnitude (state sigma) the winner is selected at (design doc 14a).",
    )
    args = parser.parse_args()

    config = load_config()
    master_seed = profile_master_seed("tune")

    print("generating tune cohorts once (reused across the whole grid)...")
    main_cohorts = generate_cohorts(config, master_seed=master_seed)
    magnitudes = sorted({*MDD_SWEEP_MAGNITUDES, config.drift.magnitude_sigma})
    drift_cohorts = {
        magnitude: generate_cohorts(
            _drift_only_config(config, magnitude),
            master_seed=master_seed,
        ).drift
        for magnitude in magnitudes
    }

    rows: list[dict[str, Any]] = []
    for rule in DECISION_RULES:
        for k in ALLOWANCE_K_GRID:
            for h in DECISION_H_GRID:
                factory = _oracle_factory(config, k, h, rule)
                stable_hits, stable_n = _ever_tier2(main_cohorts.stable, factory)
                confound_hits, confound_n = _ever_tier2(main_cohorts.confound, factory)
                spec_detections = _detections(drift_cohorts[args.spec_magnitude], factory)
                spec_56 = summarize_time_to_detection(spec_detections, within_days=56)
                rows.append(
                    {
                        "rule": rule,
                        "k": k,
                        "h": h,
                        "stable": f"{stable_hits}/{stable_n}",
                        "stable_pct": 100.0 * stable_hits / stable_n if stable_n else 0.0,
                        "confound": f"{confound_hits}/{confound_n}",
                        "confound_pct": 100.0 * confound_hits / confound_n if confound_n else 0.0,
                        "spec_within_56d_pct": spec_56["pct_detected_within_56d"],
                        "spec_median_days": spec_56["median_days"],
                    }
                )

    print(f"\ngrid results (spec magnitude {args.spec_magnitude} state-sigma):")
    header = (
        f"{'rule':>15} {'k':>5} {'h':>6} {'stable_T2':>10} {'conf_T2':>9} "
        f"{'spec<=56d%':>11} {'median_d':>9}"
    )
    print(header)
    survivors = []
    for row in rows:
        ok = (
            row["stable_pct"] <= MAX_STABLE_EVER_TIER2_PCT
            and row["confound_pct"] <= MAX_CONFOUND_EVER_TIER2_PCT
        )
        if ok:
            survivors.append(row)
        med = row["spec_median_days"]
        print(
            f"{row['rule']:>15} {row['k']:>5} {row['h']:>6} {row['stable']:>10} "
            f"{row['confound']:>9} {row['spec_within_56d_pct']:>10.1f}% "
            f"{med if med is not None else 'n/a':>9}"
            f"{'' if ok else '   [FP gate failed]'}"
        )

    if not survivors:
        print("\nno combo met the FP gate; widen the h grid upward.")
        return

    best = max(
        survivors,
        key=lambda r: (
            r["spec_within_56d_pct"],
            -(r["spec_median_days"] if r["spec_median_days"] is not None else float("inf")),
        ),
    )
    rule, k, h = best["rule"], best["k"], best["h"]
    print(f"\nwinner (FP-gated, max detection at spec magnitude): rule={rule}, k={k}, h={h}")

    print("\noracle bound at winner thresholds, per magnitude:")
    print(
        f"{'magnitude':>10} {'detected':>9} {'<=42d%':>18} {'<=56d%':>18} "
        f"{'median_d':>9} {'p90_d':>7}"
    )
    factory = _oracle_factory(config, k, h, rule)
    for magnitude in magnitudes:
        detections = _detections(drift_cohorts[magnitude], factory)
        s42 = summarize_time_to_detection(detections, within_days=42)
        s56 = summarize_time_to_detection(detections, within_days=56)
        ci42 = s42["pct_detected_within_42d_ci95"]
        ci56 = s56["pct_detected_within_56d_ci95"]
        print(
            f"{magnitude:>10.2f} "
            f"{s42['detected_count']}/{s42['cohort_size']:>4} "
            f"{s42['pct_detected_within_42d']:>6.1f} [{ci42[0]:>4.1f}-{ci42[1]:>5.1f}] "
            f"{s56['pct_detected_within_56d']:>6.1f} [{ci56[0]:>4.1f}-{ci56[1]:>5.1f}] "
            f"{s42['median_days'] if s42['median_days'] is not None else 'n/a':>9} "
            f"{s42['p90_days'] if s42['p90_days'] is not None else 'n/a':>7}"
        )

    stable_hits, stable_n = _ever_tier2(main_cohorts.stable, factory)
    ci = wilson_interval(stable_hits, stable_n)
    print(f"\nwinner stable FP: {stable_hits}/{stable_n} (CI95 {ci[0]:.1f}-{ci[1]:.1f}%)")


if __name__ == "__main__":
    main()
