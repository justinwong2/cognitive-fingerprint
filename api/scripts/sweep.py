"""Grid-search the ``drift-detector-v1`` config knobs on the tune profile.

This automates what was previously done by hand: running
``python -m app.synthetic evaluate --profile tune --detector drift --set ...``
across many knob combinations. It reuses the exact same config loading and
``--set`` override machinery as the CLI, so each run is identical to a manual
one — only the looping is automated.

Every combo is evaluated on the *same* tune cohort (the tune profile seed is
fixed in code), so differences between runs are attributable to the knobs, not
to different synthetic populations. Each run is written as a normal
``eval_tune_drift-detector-v1_*.json`` report, so ``summarize_reports.py`` /
``summary.html`` visualize the whole grid.

Tuning is done on the *tune* profile only. Never grid-search against ``report``:
that is the held-out set, and optimizing knobs against it is data leakage. Pick
the winner here, then verify it once with ``--profile report``.

Usage (from ``api/``):

    uv run python scripts/sweep.py                 # default grid (~54 runs)
    uv run python scripts/sweep.py --quick         # coarse grid (~8 runs)
    uv run python scripts/sweep.py --dry-run       # just count combos + estimate
    uv run python scripts/sweep.py --no-write-reports   # don't clutter reports/
"""

from __future__ import annotations

import argparse
import itertools
from typing import Any

from app.detection.config import load_detection_config
from app.synthetic.config import load_config
from app.synthetic.harness import run_evaluation, write_report
from app.synthetic.overrides import apply_evaluation_overrides

# M3-rework C2 drift-v2 stage grid (multi-latent world, spec-magnitude
# 1.5-sigma cohort). v2 CUSUMs run on whitened innovations (~N(0,1) under the
# null), so h lives an order of magnitude below v1's raw-z thresholds; v2 does
# not use covariance_shrinkage at all. tier2_min_groups=3 is the domain-AND
# structure the oracle proved wins on this world (keystroke+mouse share the
# motor domain, so 2-of-3 can be satisfied without linguistic evidence).
# Edit these lists between campaign stages. Keys are the canonical --set paths.
# v2 group-pooled revision: h_feature gates the per-group pooled CUSUMs and
# h_composite the all-metric pooled CUSUM; both statistics are standardized,
# so thresholds live in single-digit/low-double-digit territory.
# v2 iteration 9 stage: relaxed-confound-gate sweep (post-Checkpoint-3
# exploration; NOT a re-freeze). The diagnostic behind this stage found the
# dominant reason spec-drift users never reach Tier 2 is weak realized daily
# evidence (mean post-onset composite_z ~0.74, barely above allowance_k=0.6),
# not recovery-reset mechanics - so the productive levers are allowance_k and
# the h-thresholds. recovery_band/recovery_days and tier2_min_groups are held
# at their frozen values; they are not the lever per that diagnostic.
GRID: dict[str, list[Any]] = {
    "detection.baseline.baseline_usable_days": [42],
    "detection.cusum.allowance_k": [0.4, 0.5, 0.6],
    "detection.cusum.h_feature": [6, 8, 10, 12],
    "detection.cusum.h_composite": [6, 8, 10, 12],
    "detection.tiers.tier2_min_groups": [3],
    "detection.tiers.tier2_sustain_days": [1, 3],
}

# A cheap smoke-test grid so you can confirm the driver end-to-end fast.
QUICK_GRID: dict[str, list[Any]] = {
    "detection.baseline.covariance_shrinkage": [0.85, 0.95],
    "detection.cusum.h_feature": [85, 90],
    "detection.cusum.h_composite": [250, 300],
}

# Gate: a config must keep family-alert (Tier 2) false alarms this low to be a
# candidate at all. Among survivors we then maximize detection. These reflect the
# product invariant that holidays/illness must rarely reach a family alert.
# Iteration 9: owner relaxed the confound point-estimate target from <=6% to
# <=10% (stable stays <=3%); see tasks/m3-rework-tuning-campaign.md iter 9.
MAX_STABLE_EVER_TIER2_PCT = 3.0
MAX_CONFOUND_EVER_TIER2_PCT = 10.0

APPROX_SECONDS_PER_RUN = 15


def _combos(grid: dict[str, list[Any]]) -> list[dict[str, Any]]:
    keys = list(grid)
    return [dict(zip(keys, values, strict=True)) for values in itertools.product(*grid.values())]


def _extract(report: Any) -> dict[str, float]:
    m = report.metrics
    ttd = m["time_to_detection"]
    fp = m["false_positive"]
    # The design-doc target metric: % detected within 56d at spec magnitude
    # (1.5 sigma), read from the matching MDD sweep point.
    spec_within_56d = next(
        (
            point["detection_rate_pct"]
            for point in m["minimum_detectable_drift"]["sweep"]
            if point["magnitude_sigma"] == 1.5
        ),
        0.0,
    )
    return {
        "detect_pct": ttd["detection_rate_pct"],
        "spec_within_56d": spec_within_56d,
        "median_days": ttd["median_days"] if ttd["median_days"] is not None else float("inf"),
        "stable_ever_t2": fp["stable_pct_users_ever_tier2"],
        "confound_ever_t2": fp["confound_pct_users_ever_tier2"],
        "stable_fp_weeks": fp["stable_pct_user_weeks_tier1_plus"],
        "confound_fp_weeks": fp["confound_pct_user_weeks_tier1_plus"],
    }


def _passes_gate(row: dict[str, float]) -> bool:
    return (
        row["stable_ever_t2"] <= MAX_STABLE_EVER_TIER2_PCT
        and row["confound_ever_t2"] <= MAX_CONFOUND_EVER_TIER2_PCT
    )


def _knob_str(combo: dict[str, Any]) -> str:
    return " ".join(f"{k.split('.')[-1]}={v}" for k, v in combo.items())


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--quick", action="store_true", help="use the coarse smoke-test grid")
    parser.add_argument(
        "--dry-run", action="store_true", help="print combo count and time estimate, then exit"
    )
    parser.add_argument(
        "--no-write-reports",
        action="store_true",
        help="don't write per-run JSON reports into reports/ (leaderboard still prints)",
    )
    parser.add_argument(
        "--profile",
        default="tune",
        choices=["tune", "report"],
        help="seed profile; keep this 'tune' — report is the held-out set (default: tune)",
    )
    parser.add_argument(
        "--detector",
        default="drift",
        choices=["drift", "drift-v2"],
        help="configured detector to sweep (default: drift)",
    )
    args = parser.parse_args()

    grid = QUICK_GRID if args.quick else GRID
    combos = _combos(grid)
    est_min = len(combos) * APPROX_SECONDS_PER_RUN / 60

    print(f"Grid knobs: {list(grid)}")
    print(
        f"Combos: {len(combos)}   estimated ~{est_min:.0f} min "
        f"(~{APPROX_SECONDS_PER_RUN}s/run)   profile: {args.profile}"
    )
    if args.profile == "report":
        print(
            "WARNING: sweeping against 'report' is data leakage. Use it only to verify one "
            "chosen config, not to search."
        )
    if args.dry_run:
        return

    base_world = load_config(None)
    base_detection = load_detection_config(None)

    rows: list[tuple[dict[str, Any], dict[str, float]]] = []
    for i, combo in enumerate(combos, start=1):
        raw_overrides = [f"{path}={value}" for path, value in combo.items()]
        world, detection, applied = apply_evaluation_overrides(
            base_world, base_detection, raw_overrides
        )
        report = run_evaluation(
            world,
            profile=args.profile,
            detector=args.detector,
            detection_config=detection,
            applied_overrides=applied,
        )
        row = _extract(report)
        rows.append((combo, row))
        gate = "PASS" if _passes_gate(row) else "gate "
        print(
            f"[{i:>3}/{len(combos)}] {gate}  detect={row['detect_pct']:>5.0f}%  "
            f"spec56={row['spec_within_56d']:>5.0f}%  "
            f"med={row['median_days']:>4.0f}  stableT2={row['stable_ever_t2']:>4.1f}%  "
            f"confT2={row['confound_ever_t2']:>4.1f}%   {_knob_str(combo)}",
            flush=True,
        )
        if not args.no_write_reports:
            write_report(report)

    _print_leaderboard(rows)


def _print_leaderboard(rows: list[tuple[dict[str, Any], dict[str, float]]]) -> None:
    survivors = [(c, r) for c, r in rows if _passes_gate(r)]
    print("\n" + "=" * 80)
    print(
        f"{len(survivors)}/{len(rows)} combos passed the false-alarm gate "
        f"(stable ever-T2 <= {MAX_STABLE_EVER_TIER2_PCT}%, "
        f"confound ever-T2 <= {MAX_CONFOUND_EVER_TIER2_PCT}%)"
    )
    if not survivors:
        print("No config met the gate. Loosen the gate or widen the grid.")
        return

    # Best: highest spec-magnitude detection within 56d (the design-doc target
    # metric), then overall detection, then fastest, then lowest confound noise.
    survivors.sort(
        key=lambda cr: (
            -cr[1]["spec_within_56d"],
            -cr[1]["detect_pct"],
            cr[1]["median_days"],
            cr[1]["confound_fp_weeks"],
        )
    )
    print("\nTop candidates (best first):")
    print(f"  {'spec56':>7}{'detect':>7}{'med_d':>7}{'stblT2':>8}{'confT2':>8}{'confWk':>8}  knobs")
    for combo, r in survivors[:8]:
        print(
            f"  {r['spec_within_56d']:>6.0f}%{r['detect_pct']:>6.0f}%{r['median_days']:>7.0f}"
            f"{r['stable_ever_t2']:>7.1f}%{r['confound_ever_t2']:>7.1f}%"
            f"{r['confound_fp_weeks']:>7.2f}%  {_knob_str(combo)}"
        )

    winner_combo, winner_row = survivors[0]
    print("\n" + "-" * 80)
    print("WINNER - put these into config/detection.yaml:")
    for path, value in winner_combo.items():
        print(f"  {path} = {value}")
    print(
        f"  -> tune detection {winner_row['detect_pct']:.0f}%, "
        f"stable ever-T2 {winner_row['stable_ever_t2']:.1f}%, "
        f"confound ever-T2 {winner_row['confound_ever_t2']:.1f}%"
    )
    print("\nNext: set those in config/detection.yaml, then verify ONCE on held-out data:")
    print("  uv run python -m app.synthetic evaluate --profile report --detector drift")


if __name__ == "__main__":
    main()
