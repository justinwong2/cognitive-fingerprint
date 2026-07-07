"""Summarize evaluation reports in ``api/reports/`` into one readable view.

The evaluation harness (``app/synthetic/harness.py``) drops one JSON file per
run into ``api/reports/`` (gitignored). Those pile up fast during hyperparameter
tuning, and each file buries a handful of headline numbers under a large config
snapshot. This script reads every report, pulls out the headline metrics, and
emits:

  * a console leaderboard grouped by detector + profile, and
  * a self-contained HTML dashboard (no external libraries) with a
    detection-rate vs false-positive scatter so the tuning tradeoff is visible.

Usage (from ``api/``):

    uv run python scripts/summarize_reports.py            # console + HTML
    uv run python scripts/summarize_reports.py --open     # also open the HTML
    uv run python scripts/summarize_reports.py --html-only

Nothing here is diagnostic or user-facing; it is a developer aid for reading
eval output.
"""

from __future__ import annotations

import argparse
import json
import webbrowser
from dataclasses import dataclass, field
from pathlib import Path

REPORTS_DIR = Path(__file__).resolve().parents[1] / "reports"

# Detection knobs we care about when comparing tuning runs. Reports store these
# under ``applied_overrides`` keyed by a long canonical path; we show the leaf.
KNOB_ORDER = [
    "baseline_usable_days",
    "covariance_shrinkage",
    "h_feature",
    "h_composite",
    "tier1_sustain_days",
    "tier2_sustain_days",
]


@dataclass
class Summary:
    """The headline numbers pulled out of one report file."""

    path: Path
    detector: str
    profile: str
    generated_at: str
    cohort_sizes: dict
    detection_rate_pct: float | None
    detected_count: int | None
    cohort_size: int | None
    median_days: float | None
    p90_days: float | None
    pct_within_42d: float | None
    stable_fp_weeks_pct: float | None
    stable_ever_tier2_pct: float | None
    confound_fp_weeks_pct: float | None
    confound_ever_tier2_pct: float | None
    mdd_sigma: float | None
    knobs: dict = field(default_factory=dict)

    @property
    def label(self) -> str:
        return f"{self.detector} / {self.profile}"


def _get(d: dict, *keys, default=None):
    """Return the first present key from ``keys`` in ``d``."""
    for k in keys:
        if k in d and d[k] is not None:
            return d[k]
    return default


def load_summary(path: Path) -> Summary | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return None
    if "metrics" not in data:
        return None

    metrics = data["metrics"]
    ttd = metrics.get("time_to_detection", {})
    fp = metrics.get("false_positive", {})
    mdd = metrics.get("minimum_detectable_drift", {})

    # profile is absent in the oldest schema; infer "legacy" so it still shows.
    profile = data.get("profile") or "legacy"

    knobs = {}
    for ov in data.get("applied_overrides", []):
        leaf = ov.get("canonical_path", ov.get("path", "")).split(".")[-1]
        knobs[leaf] = ov.get("value")

    return Summary(
        path=path,
        detector=data.get("detector", "?"),
        profile=profile,
        generated_at=data.get("generated_at", ""),
        cohort_sizes=data.get("cohort_sizes", {}),
        detection_rate_pct=ttd.get("detection_rate_pct"),
        detected_count=ttd.get("detected_count"),
        cohort_size=ttd.get("cohort_size"),
        median_days=ttd.get("median_days"),
        p90_days=ttd.get("p90_days"),
        pct_within_42d=ttd.get("pct_detected_within_42d"),
        # New schema: *_user_weeks_tier1_plus. Old schema: *_users_ever_tier1_plus.
        stable_fp_weeks_pct=_get(
            fp,
            "stable_pct_user_weeks_tier1_plus",
            "stable_pct_users_ever_tier1_plus",
        ),
        stable_ever_tier2_pct=fp.get("stable_pct_users_ever_tier2"),
        confound_fp_weeks_pct=fp.get("confound_pct_user_weeks_tier1_plus"),
        confound_ever_tier2_pct=fp.get("confound_pct_users_ever_tier2"),
        mdd_sigma=mdd.get("mdd_sigma"),
        knobs=knobs,
    )


def load_all() -> list[Summary]:
    summaries = [
        s for p in sorted(REPORTS_DIR.glob("*.json")) if (s := load_summary(p)) is not None
    ]
    return summaries


# --------------------------------------------------------------------------- #
# Console output
# --------------------------------------------------------------------------- #


def _fmt(value, spec="{:.1f}", dash="-") -> str:
    return spec.format(value) if isinstance(value, (int, float)) else dash


def print_console(summaries: list[Summary]) -> None:
    groups: dict[str, list[Summary]] = {}
    for s in summaries:
        groups.setdefault(s.label, []).append(s)

    print(f"\nFound {len(summaries)} report(s) in {REPORTS_DIR}\n")

    for label in sorted(groups):
        rows = sorted(
            groups[label],
            key=lambda s: (
                -(s.detection_rate_pct or -1),
                s.stable_fp_weeks_pct if s.stable_fp_weeks_pct is not None else 1e9,
            ),
        )
        print("=" * 92)
        print(f"{label}   ({len(rows)} run(s))")
        print("-" * 92)
        header = (
            f"{'time':<15}{'detect%':>8}{'med_d':>7}{'p90_d':>7}"
            f"{'stableFP%':>11}{'confFP%':>9}  knobs"
        )
        print(header)
        for s in rows:
            when = s.generated_at[5:16].replace("T", " ") if s.generated_at else "?"
            knob_str = " ".join(f"{k}={s.knobs[k]}" for k in KNOB_ORDER if k in s.knobs)
            print(
                f"{when:<15}"
                f"{_fmt(s.detection_rate_pct, '{:.0f}'):>8}"
                f"{_fmt(s.median_days, '{:.0f}'):>7}"
                f"{_fmt(s.p90_days, '{:.0f}'):>7}"
                f"{_fmt(s.stable_fp_weeks_pct, '{:.2f}'):>11}"
                f"{_fmt(s.confound_fp_weeks_pct, '{:.2f}'):>9}"
                f"  {knob_str}"
            )
        print()


# --------------------------------------------------------------------------- #
# HTML dashboard (self-contained, no external assets)
# --------------------------------------------------------------------------- #


def _scatter_svg(summaries: list[Summary]) -> str:
    """Detection-rate (y) vs stable false-positive weeks (x). Top-left is best."""
    pts = [
        s
        for s in summaries
        if s.detection_rate_pct is not None and s.stable_fp_weeks_pct is not None
    ]
    if not pts:
        return "<p class='muted'>No points with both detection and false-positive numbers.</p>"

    w, h, pad = 620, 380, 46
    max_fp = max((s.stable_fp_weeks_pct for s in pts), default=1) or 1
    max_fp = max(max_fp, 5)

    def x(fp: float) -> float:
        return pad + (fp / max_fp) * (w - 2 * pad)

    def y(dr: float) -> float:
        return (h - pad) - (dr / 100) * (h - 2 * pad)

    colors = {"tune": "#6aa9ff", "report": "#ff8f5e", "legacy": "#9b8bff"}
    parts = [f"<svg viewBox='0 0 {w} {h}' width='100%' role='img'>"]

    # ideal-region shading (low FP, high detect)
    parts.append(
        f"<rect x='{pad}' y='{pad}' width='{(5 / max_fp) * (w - 2 * pad):.0f}' "
        f"height='{(h - 2 * pad) * 0.2:.0f}' fill='#3ddc8422'/>"
    )
    # axes
    parts.append(
        f"<line x1='{pad}' y1='{h - pad}' x2='{w - pad}' y2='{h - pad}' stroke='#888'/>"
        f"<line x1='{pad}' y1='{pad}' x2='{pad}' y2='{h - pad}' stroke='#888'/>"
    )
    # gridlines / y labels (detection %)
    for dr in (0, 25, 50, 75, 100):
        yy = y(dr)
        parts.append(
            f"<line x1='{pad}' y1='{yy:.0f}' x2='{w - pad}' y2='{yy:.0f}' "
            f"stroke='#8882' stroke-dasharray='3'/>"
            f"<text x='{pad - 8}' y='{yy + 4:.0f}' text-anchor='end' "
            f"font-size='11' fill='#999'>{dr}%</text>"
        )
    # x labels (false positive %)
    for i in range(5):
        fp = max_fp * i / 4
        xx = x(fp)
        parts.append(
            f"<text x='{xx:.0f}' y='{h - pad + 16:.0f}' text-anchor='middle' "
            f"font-size='11' fill='#999'>{fp:.0f}%</text>"
        )
    # points
    for s in pts:
        cx, cy = x(s.stable_fp_weeks_pct), y(s.detection_rate_pct)
        c = colors.get(s.profile, "#aaa")
        tip = (
            f"{s.label}\ndetect {s.detection_rate_pct:.0f}%  stableFP {s.stable_fp_weeks_pct:.2f}%"
        )
        parts.append(
            f"<circle cx='{cx:.1f}' cy='{cy:.1f}' r='6' fill='{c}' "
            f"fill-opacity='0.75' stroke='#0006'><title>{tip}</title></circle>"
        )
    # axis titles
    parts.append(
        f"<text x='{w / 2:.0f}' y='{h - 6}' text-anchor='middle' font-size='12' "
        f"fill='#bbb'>stable-cohort false-positive weeks (%) &rarr; lower is better</text>"
    )
    parts.append(
        f"<text x='14' y='{h / 2:.0f}' text-anchor='middle' font-size='12' fill='#bbb' "
        f"transform='rotate(-90 14 {h / 2:.0f})'>detection rate (%) &rarr; higher is better</text>"
    )
    parts.append("</svg>")
    return "".join(parts)


def _row_html(s: Summary) -> str:
    when = s.generated_at[:16].replace("T", " ") if s.generated_at else "?"
    knob_str = ", ".join(f"{k}={s.knobs[k]}" for k in KNOB_ORDER if k in s.knobs) or "—"
    cells = [
        when,
        f"<span class='pill p-{s.profile}'>{s.profile}</span>",
        _fmt(s.detection_rate_pct, "{:.0f}%"),
        _fmt(s.median_days, "{:.0f}"),
        _fmt(s.p90_days, "{:.0f}"),
        _fmt(s.pct_within_42d, "{:.0f}%"),
        _fmt(s.stable_fp_weeks_pct, "{:.2f}%"),
        _fmt(s.confound_fp_weeks_pct, "{:.2f}%"),
        f"<code>{knob_str}</code>",
    ]
    return "<tr>" + "".join(f"<td>{c}</td>" for c in cells) + "</tr>"


def build_html(summaries: list[Summary]) -> str:
    groups: dict[str, list[Summary]] = {}
    for s in summaries:
        groups.setdefault(s.detector, []).append(s)

    sections = []
    for detector in sorted(groups):
        rows = sorted(
            groups[detector],
            key=lambda s: (
                s.profile,
                -(s.detection_rate_pct or -1),
                s.stable_fp_weeks_pct if s.stable_fp_weeks_pct is not None else 1e9,
            ),
        )
        body = "".join(_row_html(s) for s in rows)
        sections.append(
            f"<h2>{detector} <span class='muted'>({len(rows)} runs)</span></h2>"
            "<div class='scroll'><table><thead><tr>"
            "<th>generated</th><th>profile</th><th>detect</th><th>median&nbsp;d</th>"
            "<th>p90&nbsp;d</th><th>&le;42d</th><th>stable&nbsp;FP</th>"
            "<th>confound&nbsp;FP</th><th>detection knobs (overrides)</th>"
            f"</tr></thead><tbody>{body}</tbody></table></div>"
        )

    scatter = _scatter_svg(summaries)
    return f"""<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Eval reports summary</title>
<style>
 :root {{ color-scheme: light dark; }}
 body {{ font: 14px/1.5 system-ui, sans-serif; margin: 0; padding: 24px;
        background:#14171c; color:#e6e6e6; }}
 h1 {{ margin:0 0 4px; }} h2 {{ margin:28px 0 8px; }}
 .muted {{ color:#8a8f98; font-weight:400; }}
 .grid {{ display:flex; gap:24px; flex-wrap:wrap; align-items:flex-start; }}
 .card {{ background:#1c2128; border:1px solid #2a2f37; border-radius:10px;
         padding:16px; }}
 .scroll {{ overflow-x:auto; }}
 table {{ border-collapse:collapse; width:100%; font-size:13px; }}
 th,td {{ text-align:right; padding:5px 10px; border-bottom:1px solid #262b33;
         white-space:nowrap; }}
 th:first-child, td:first-child, td code {{ text-align:left; }}
 th {{ color:#9aa0aa; font-weight:600; position:sticky; top:0; background:#14171c; }}
 code {{ color:#8fd6ff; font-size:12px; }}
 .pill {{ padding:1px 8px; border-radius:20px; font-size:12px; }}
 .p-tune {{ background:#6aa9ff33; color:#8ec1ff; }}
 .p-report {{ background:#ff8f5e33; color:#ffb38f; }}
 .p-legacy {{ background:#9b8bff33; color:#c3b8ff; }}
 .legend span {{ margin-right:14px; }}
 .dot {{ display:inline-block; width:10px; height:10px; border-radius:50%;
        margin-right:5px; vertical-align:middle; }}
</style></head><body>
<h1>Evaluation reports summary</h1>
<p class="muted">{len(summaries)} report(s) from <code>api/reports/</code>.
 Best runs sit top-left of the scatter: high detection, near-zero false positives.</p>
<div class="grid">
 <div class="card">
  <h2 style="margin-top:0">Detection vs false positives</h2>
  <div class="legend">
   <span><i class="dot" style="background:#6aa9ff"></i>tune (dev set)</span>
   <span><i class="dot" style="background:#ff8f5e"></i>report (held-out)</span>
   <span><i class="dot" style="background:#9b8bff"></i>legacy</span>
  </div>
  {scatter}
  <p class="muted" style="max-width:600px">Green band = the goal region
   (&ge;80% detection, &le;5% stable false-positive weeks). Hover a point for values.</p>
 </div>
</div>
{"".join(sections)}
</body></html>"""


# --------------------------------------------------------------------------- #


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--html-only", action="store_true", help="skip console table")
    parser.add_argument("--open", action="store_true", help="open the HTML when done")
    parser.add_argument(
        "--out",
        type=Path,
        default=REPORTS_DIR / "summary.html",
        help="HTML output path (default: reports/summary.html)",
    )
    args = parser.parse_args()

    summaries = load_all()
    if not summaries:
        print(f"No parseable reports found in {REPORTS_DIR}")
        return

    if not args.html_only:
        print_console(summaries)

    args.out.write_text(build_html(summaries), encoding="utf-8")
    print(f"HTML dashboard written to {args.out}")
    if args.open:
        webbrowser.open(args.out.as_uri())


if __name__ == "__main__":
    main()
