"""Dump a seed-demo scenario history to CSV for inspection (no DB, no HTTP).

This does NOT touch the API or Postgres. It regenerates the same in-memory
history that `python -m app.synthetic seed-demo --scenario <s>` would upload,
replays the shared dashboard model to get the overall-steadiness line the
desktop chart plots, and writes one CSV row per generated day.

Usage:
    uv run python scripts/dump_demo_csv.py --scenario drift --out demo_drift.csv
"""

from __future__ import annotations

import argparse
import csv
from datetime import date

from app.dashboard.model import build_dashboard_model
from app.detection.config import load_detection_config
from app.synthetic.config import load_config
from app.synthetic.seed_demo import (
    DEFAULT_SEED_DEVICE_ID,
    DEFAULT_SEED_USER_ID,
    SEED_DEMO_MASTER_SEEDS,
    build_seed_demo_history,
)


def main() -> int:
    parser = argparse.ArgumentParser(prog="dump_demo_csv")
    parser.add_argument("--scenario", choices=("stable", "holiday-dip", "drift"), default="drift")
    parser.add_argument("--out", default="demo_history.csv")
    parser.add_argument(
        "--end-date",
        default=None,
        help="History end date YYYY-MM-DD (defaults to 2026-07-07).",
    )
    args = parser.parse_args()

    end_date = date.fromisoformat(args.end_date) if args.end_date else date(2026, 7, 7)

    config = load_config(None)
    detection_config = load_detection_config(None)

    days = build_seed_demo_history(
        config,
        scenario=args.scenario,
        user_id=DEFAULT_SEED_USER_ID,
        device_id=DEFAULT_SEED_DEVICE_ID,
        end_date=end_date,
    )
    computation = build_dashboard_model(days, detection_config)
    steadiness = {p.date: p for p in computation.model.overall_steadiness}

    # Flatten feature groups into stable column order.
    metric_columns: list[str] = []
    for day in days:
        for group, metrics in day.feature_groups.items():
            for metric in metrics:
                col = f"{group}.{metric}"
                if col not in metric_columns:
                    metric_columns.append(col)

    header = ["date", "usable_day", "composite_z", "tier", *metric_columns]
    with open(args.out, "w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(header)
        for day in days:
            point = steadiness.get(day.date)
            row = [
                day.date.isoformat(),
                int(day.quality.usable_day),
                "" if point is None or point.composite_z is None else f"{point.composite_z:.4f}",
                "" if point is None else point.tier,
            ]
            for col in metric_columns:
                group, metric = col.split(".", 1)
                value = day.feature_groups.get(group, {}).get(metric)
                row.append("" if value is None else f"{value:.6f}")
            writer.writerow(row)

    seed = SEED_DEMO_MASTER_SEEDS[args.scenario]
    scored = [p for p in computation.model.overall_steadiness if p.composite_z is not None]
    print(f"scenario={args.scenario} seed={seed} rows={len(days)}")
    print(f"final tier={computation.model.tier} calibrating={computation.model.calibrating}")
    if scored:
        print(
            f"steadiness(composite_z) first={scored[0].composite_z:.3f} last={scored[-1].composite_z:.3f}"
        )
    print(f"wrote {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
