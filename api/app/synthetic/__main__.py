"""CLI entry point: ``python -m app.synthetic evaluate``.

``evaluate`` runs in memory (no DB, no Docker). ``seed-demo`` lands in slice 6.
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence

from app.synthetic.config import ConfigError, load_config
from app.synthetic.harness import format_console_table, run_evaluation, write_report


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="app.synthetic")
    subparsers = parser.add_subparsers(dest="command", required=True)

    evaluate = subparsers.add_parser(
        "evaluate",
        help="Generate cohorts in memory, run the stub detector, and print metrics.",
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
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)

    if args.command == "evaluate":
        try:
            config = load_config(args.config)
        except ConfigError as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 2

        report = run_evaluation(config, profile=args.profile)
        path = write_report(report)
        print(format_console_table(report))
        print(f"\nreport written: {path}")
        return 0

    parser.error(f"unknown command: {args.command}")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
