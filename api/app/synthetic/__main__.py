"""CLI entry point: ``python -m app.synthetic evaluate|seed-demo``.

``evaluate`` runs in memory (no DB, no Docker). ``seed-demo`` uses the real
HTTP ingestion route and therefore expects the API stack to be running.
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence

from app.detection.config import ConfigError as DetectionConfigError
from app.detection.config import load_detection_config
from app.synthetic.config import ConfigError as SyntheticConfigError
from app.synthetic.config import load_config
from app.synthetic.harness import format_console_table, run_evaluation, write_report
from app.synthetic.overrides import OverrideError, apply_evaluation_overrides
from app.synthetic.seed_demo import (
    DEFAULT_API_BASE_URL,
    DEFAULT_SEED_DEVICE_ID,
    DEFAULT_SEED_USER_ID,
    SEED_DEMO_SOURCE,
    SeedDemoError,
    run_seed_demo,
)


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="app.synthetic")
    subparsers = parser.add_subparsers(dest="command", required=True)

    evaluate = subparsers.add_parser(
        "evaluate",
        help="Generate cohorts in memory, run a detector, and print metrics.",
    )
    evaluate.add_argument(
        "--config",
        default=None,
        help="Path to a synthetic config YAML (defaults to the packaged default.yaml).",
    )
    evaluate.add_argument(
        "--profile",
        choices=("tune", "report"),
        default="tune",
        help="Evaluation seed profile; tune/report are disjoint code-owned namespaces.",
    )
    evaluate.add_argument(
        "--detector",
        choices=("drift", "drift-v2", "stub", "oracle"),
        default="drift",
        help=(
            "Detector to evaluate; drift is the configured M3 detector, drift-v2 the "
            "whitened/direction-corrected rework candidate, stub is the M2 reference, "
            "oracle is the tune-only detectability bound (reads ground truth)."
        ),
    )
    evaluate.add_argument(
        "--detection-config",
        default=None,
        help="Path to a detection config YAML (defaults to api/config/detection.yaml).",
    )
    evaluate.add_argument(
        "--set",
        action="append",
        default=[],
        dest="overrides",
        metavar="PATH=VALUE",
        help=(
            "Repeatable config override for sweeps, prefixed with world. or detection. "
            "(example: --set detection.cusum.h_composite=5.0)."
        ),
    )

    seed_demo = subparsers.add_parser(
        "seed-demo",
        help="Generate one demo history and POST it through real ingestion.",
    )
    seed_demo.add_argument(
        "--scenario",
        choices=("stable", "holiday-dip", "drift"),
        required=True,
        help="Demo history shape to seed.",
    )
    seed_demo.add_argument(
        "--config",
        default=None,
        help="Path to a synthetic config YAML (defaults to the packaged default.yaml).",
    )
    seed_demo.add_argument(
        "--api-base-url",
        default=None,
        help=f"API origin to seed (defaults to API_BASE_URL or {DEFAULT_API_BASE_URL}).",
    )
    seed_demo.add_argument(
        "--user-id",
        default=DEFAULT_SEED_USER_ID,
        help=f"Target user id (defaults to {DEFAULT_SEED_USER_ID}).",
    )
    seed_demo.add_argument(
        "--device-id",
        default=DEFAULT_SEED_DEVICE_ID,
        help="Target desktop device id; pass the persisted id from the Electron app.",
    )
    seed_demo.add_argument(
        "--timeout-seconds",
        type=float,
        default=10.0,
        help="Per-day HTTP request timeout.",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)

    if args.command == "evaluate":
        if args.detector == "oracle" and args.profile == "report":
            print(
                "error: the oracle bound reads generator ground truth and is "
                "tune-profile analysis tooling only; it never runs on --profile report.",
                file=sys.stderr,
            )
            return 2
        try:
            config = load_config(args.config)
            detection_config = (
                load_detection_config(args.detection_config)
                if args.detector in ("drift", "drift-v2")
                else None
            )
            config, detection_config, applied_overrides = apply_evaluation_overrides(
                config,
                detection_config,
                args.overrides,
            )
        except (SyntheticConfigError, DetectionConfigError, OverrideError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 2

        report = run_evaluation(
            config,
            profile=args.profile,
            detector=args.detector,
            detection_config=detection_config,
            applied_overrides=applied_overrides,
        )
        path = write_report(report)
        print(format_console_table(report))
        print(f"\nreport written: {path}")
        return 0
    if args.command == "seed-demo":
        try:
            config = load_config(args.config)
            result = run_seed_demo(
                config,
                scenario=args.scenario,
                api_base_url=args.api_base_url,
                user_id=args.user_id,
                device_id=args.device_id,
                timeout_seconds=args.timeout_seconds,
            )
        except (SyntheticConfigError, SeedDemoError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 2

        print(
            f"seeded {result.posted_count} {SEED_DEMO_SOURCE} rows "
            f"({result.skipped_absent_days} absent days skipped) "
            f"for {result.user_id}/{result.device_id} "
            f"{result.start_date}..{result.end_date}"
        )
        return 0

    parser.error(f"unknown command: {args.command}")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
