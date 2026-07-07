from __future__ import annotations

import logging
import math
from typing import Annotated

from fastapi import APIRouter, Depends, Request
from fastapi.responses import HTMLResponse

from app.config import Settings
from app.db.models import DailyFeatureVector as DailyFeatureVectorRow
from app.db.repositories import list_daily_feature_vectors
from app.dependencies import get_settings
from app.detection.config import Direction, load_detection_config
from app.notifications.caregiver_access import get_caregiver_access_store, verify_token
from app.notifications.caregivers import get_caregiver_directory
from app.notifications.renderer import FEATURE_GROUP_LABELS, _env

logger = logging.getLogger(__name__)

router = APIRouter(tags=["caregiver"])
SettingsDep = Annotated[Settings, Depends(get_settings)]

BASELINE_USABLE_DAYS = 42
RECENT_TREND_DAYS = 21
USUAL_RANGE_Z = 1.5
WATCH_RANGE_Z = 2.5


def _display_name(user_id: str, settings: Settings) -> str:
    try:
        mapping = get_caregiver_directory(settings).get(user_id)
    except Exception:
        logger.exception("caregiver_display_name_lookup_failed", extra={"user_id": user_id})
        mapping = None
    return mapping.display_name if mapping is not None else "your person"


def _metric_specs() -> list[tuple[str, str, Direction]]:
    config = load_detection_config()
    return [(metric.group, metric.metric, metric.direction) for metric in config.metrics]


def _metric_value(row: DailyFeatureVectorRow, group: str, metric: str) -> float | None:
    value = row.feature_groups.get(group, {}).get(metric)
    if isinstance(value, int | float) and math.isfinite(float(value)):
        return float(value)
    return None


def _mean(values: list[float]) -> float:
    return sum(values) / len(values)


def _sd(values: list[float]) -> float:
    if len(values) < 2:
        return 0.001
    mean = _mean(values)
    variance = sum((value - mean) ** 2 for value in values) / (len(values) - 1)
    return max(math.sqrt(variance), 0.001)


def _line_chart(composites: list[float]) -> dict[str, str | list[dict[str, str]]]:
    recent = composites[-RECENT_TREND_DAYS:]
    if not recent:
        return {"points": "", "fill_points": "", "days": []}

    width = 640
    height = 180
    usable_height = 118
    top = 30
    denominator = max(len(recent) - 1, 1)
    capped = [max(0.0, min(WATCH_RANGE_Z + 0.75, value)) for value in recent]
    max_value = WATCH_RANGE_Z + 0.75
    points: list[str] = []
    days: list[dict[str, str]] = []

    for index, value in enumerate(capped):
        x = 24 + (index / denominator) * (width - 48)
        y = top + usable_height - (value / max_value) * usable_height
        points.append(f"{x:.1f},{y:.1f}")
        level = "0" if value <= USUAL_RANGE_Z else "1" if value <= WATCH_RANGE_Z else "2"
        days.append({"x": f"{x:.1f}", "y": f"{y:.1f}", "level": level})

    fill_points = f"24,{height - 28} {' '.join(points)} {width - 24},{height - 28}"
    return {"points": " ".join(points), "fill_points": fill_points, "days": days}


def _score_rows(
    rows: list[DailyFeatureVectorRow],
) -> tuple[list[int], dict[str, str | list[dict[str, str]]], list[dict[str, str]], float]:
    usable_rows = sorted((row for row in rows if row.usable_day), key=lambda row: row.date)
    if len(usable_rows) < 4:
        return [], _line_chart([]), _waiting_signal_cards(), 0.0

    baseline_count = min(BASELINE_USABLE_DAYS, max(3, len(usable_rows) // 2))
    baseline_rows = usable_rows[:baseline_count]
    metric_specs = _metric_specs()
    metric_baselines: list[tuple[str, str, Direction, float, float]] = []

    for group, metric, direction in metric_specs:
        values = [
            value
            for row in baseline_rows
            if (value := _metric_value(row, group, metric)) is not None
        ]
        if len(values) >= 3:
            metric_baselines.append((group, metric, direction, _mean(values), _sd(values)))

    if not metric_baselines:
        return [], _waiting_signal_cards(), 0.0

    group_scores_by_day: list[dict[str, float]] = []
    trend: list[int] = []
    composites: list[float] = []
    for row in usable_rows:
        grouped: dict[str, list[float]] = {}
        for group, metric, direction, baseline_mean, baseline_sd in metric_baselines:
            value = _metric_value(row, group, metric)
            if value is None:
                continue
            raw_z = (value - baseline_mean) / baseline_sd
            corrected_z = -raw_z if direction == Direction.LOWER_WORSE else raw_z
            grouped.setdefault(group, []).append(max(-4.0, min(4.0, corrected_z)))

        group_scores = {
            group: max(0.0, _mean(values)) for group, values in grouped.items() if values
        }
        group_scores_by_day.append(group_scores)
        composite = max(0.0, _mean(list(group_scores.values()))) if group_scores else 0.0
        composites.append(composite)
        trend.append(0 if composite <= USUAL_RANGE_Z else 1 if composite <= WATCH_RANGE_Z else 2)

    latest_scores = group_scores_by_day[-1] if group_scores_by_day else {}
    latest_composite = (
        max(0.0, _mean(list(latest_scores.values()))) if latest_scores else 0.0
    )
    return (
        trend[-RECENT_TREND_DAYS:],
        _line_chart(composites),
        _signal_cards(latest_scores),
        latest_composite,
    )


def _signal_cards(scores: dict[str, float]) -> list[dict[str, str]]:
    cards: list[dict[str, str]] = []
    for group in ("keystroke", "mouse", "linguistic", "usage"):
        label = FEATURE_GROUP_LABELS.get(group)
        if label is None:
            continue
        score = scores.get(group)
        if score is None:
            cards.append(
                {
                    "label": label,
                    "status": "Waiting",
                    "detail": "More saved days are needed.",
                    "class_name": "waiting",
                }
            )
        elif score <= USUAL_RANGE_Z:
            cards.append(
                {
                    "label": label,
                    "status": "Steady",
                    "detail": "Close to the usual baseline.",
                    "class_name": "steady",
                }
            )
        else:
            cards.append(
                {
                    "label": label,
                    "status": "Watch",
                    "detail": "Showing more variation than usual lately.",
                    "class_name": "watch",
                }
            )
    return cards


def _waiting_signal_cards() -> list[dict[str, str]]:
    return [
        {
            "label": label,
            "status": "Waiting",
            "detail": "More saved days are needed.",
            "class_name": "waiting",
        }
        for group in ("keystroke", "mouse", "linguistic", "usage")
        if (label := FEATURE_GROUP_LABELS.get(group)) is not None
    ]


def _render_no_data_dashboard(name: str) -> str:
    return _env.get_template("caregiver_dashboard.html").render(
        display_name=name,
        status_headline="No patterns to show yet.",
        status_detail=f"Once {name} has used their device for a little while, "
        "their steadiness trend will appear here.",
        drifting_labels=[],
        signal_cards=_waiting_signal_cards(),
        trend=[],
        trend_graph=_line_chart([]),
        recent_days=0,
        last_updated=None,
    )


def _render_dashboard(
    *,
    display_name: str,
    rows: list[DailyFeatureVectorRow],
) -> str:
    trend, trend_graph, signal_cards, latest_composite = _score_rows(rows)
    last_updated = max((row.date for row in rows), default=None)
    if not trend:
        return _render_no_data_dashboard(display_name)

    if latest_composite <= USUAL_RANGE_Z:
        status_headline = "Things look steady."
        status_detail = f"{display_name}'s everyday patterns are close to their usual baseline."
        drifting_labels: list[str] = []
    else:
        status_headline = "A change worth a gentle check-in."
        status_detail = (
            f"Some of {display_name}'s aggregate patterns have moved outside their usual "
            "range. This is not a diagnosis, but it may be worth a caring conversation."
        )
        drifting_labels = [
            card["label"] for card in signal_cards if card["class_name"] == "watch"
        ]

    return _env.get_template("caregiver_dashboard.html").render(
        display_name=display_name,
        status_headline=status_headline,
        status_detail=status_detail,
        drifting_labels=drifting_labels,
        signal_cards=signal_cards,
        trend=trend,
        trend_graph=trend_graph,
        recent_days=len(trend),
        last_updated=last_updated.isoformat() if last_updated is not None else None,
    )


@router.get("/caregiver/{token}", response_class=HTMLResponse)
def read_caregiver_dashboard(
    token: str,
    request: Request,
    settings: SettingsDep,
) -> HTMLResponse:
    """Render the read-only caregiver dashboard for a valid magic-link token."""
    try:
        grant = verify_token(get_caregiver_access_store(settings), raw_token=token)
    except Exception:
        logger.exception("caregiver_token_lookup_failed")
        inactive = _env.get_template("caregiver_link_inactive.html").render()
        return HTMLResponse(content=inactive, status_code=404)

    if grant is None:
        logger.info("caregiver_link_rejected")
        inactive = _env.get_template("caregiver_link_inactive.html").render()
        return HTMLResponse(content=inactive, status_code=404)

    display_name = _display_name(grant.user_id, settings)
    try:
        database = getattr(request.app.state, "database", None)
        if database is None:
            rows = []
        else:
            with database.session_factory() as session:
                rows = list_daily_feature_vectors(session, grant.user_id)
    except Exception:
        logger.exception(
            "caregiver_dashboard_history_lookup_failed",
            extra={"user_id": grant.user_id},
        )
        rows = []

    if not rows:
        return HTMLResponse(content=_render_no_data_dashboard(display_name), status_code=200)

    return HTMLResponse(
        content=_render_dashboard(display_name=display_name, rows=rows),
        status_code=200,
    )
