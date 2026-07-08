from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.responses import HTMLResponse
from sqlalchemy.orm import Session

from app.auth import get_auth_store
from app.config import Settings
from app.dashboard.model import (
    DashboardModel,
    SteadinessPoint,
    build_dashboard_model,
    requests_from_rows,
)
from app.db.models import DailyFeatureVector as DailyFeatureVectorRow
from app.db.repositories import list_daily_feature_vectors
from app.dependencies import get_db_session, get_settings
from app.detection.config import load_detection_config
from app.notifications.caregiver_access import get_caregiver_access_store, verify_token
from app.notifications.caregivers import CaregiverMapping, get_caregiver_directory
from app.notifications.renderer import _env

logger = logging.getLogger(__name__)

router = APIRouter(tags=["caregiver"])
SessionDep = Annotated[Session, Depends(get_db_session)]
SettingsDep = Annotated[Settings, Depends(get_settings)]

TREND_DAYS = 31
TREND_WIDTH = 720
TREND_HEIGHT = 280
TREND_PADDING_LEFT = 42
TREND_PADDING_RIGHT = 20
TREND_PADDING_TOP = 30
TREND_PADDING_BOTTOM = 54


@dataclass(frozen=True)
class ShareContext:
    owner_name: str
    viewer_name: str


@dataclass(frozen=True)
class TrendPointView:
    date: str
    tier: int
    x: float
    y: float


@dataclass(frozen=True)
class TrendSegmentView:
    points: str
    recent: bool


@dataclass(frozen=True)
class TrendProjectionView:
    x1: float
    y1: float
    x2: float
    y2: float


@dataclass(frozen=True)
class TrendRecentZoneView:
    x: float
    width: float


@dataclass(frozen=True)
class ScoredTrendPointView:
    point: SteadinessPoint
    index: int
    view: TrendPointView


@dataclass(frozen=True)
class TrendView:
    points: list[TrendPointView]
    segments: list[TrendSegmentView]
    band_y: float
    band_height: float
    usual_y: float
    high_grid_y: float
    low_grid_y: float
    normal_label_y: float
    ticks: list[dict[str, float | str]]
    projection: TrendProjectionView | None
    recent_zone: TrendRecentZoneView | None


def _share_context(user_id: str, settings: Settings) -> ShareContext:
    try:
        mapping = get_caregiver_directory(settings).get(user_id)
    except Exception:  # a directory outage must not break the read-only view
        mapping = None

    if mapping is None:
        return ShareContext(
            owner_name=_owner_display_name(user_id, None, settings), viewer_name="Family"
        )

    return ShareContext(
        owner_name=_owner_display_name(user_id, mapping, settings),
        viewer_name=_viewer_name(mapping),
    )


def _owner_display_name(
    user_id: str,
    mapping: CaregiverMapping | None,
    settings: Settings,
) -> str:
    try:
        user = get_auth_store(settings).get_user_by_id(user_id)
    except Exception:
        user = None
    if user is not None and user.display_name.strip():
        return user.display_name.strip()
    if mapping is not None and mapping.display_name.strip():
        return mapping.display_name.strip()
    return "your person"


def _viewer_name(mapping: CaregiverMapping) -> str:
    """The caregiver's own name for the "viewing as" label.

    Prefer the caregiver's saved name; fall back to a friendly form of the email
    local part only when no name was captured.
    """
    if mapping.caregiver_name.strip():
        return mapping.caregiver_name.strip()
    return _viewer_name_from_email(mapping.caregiver_email)


def _viewer_name_from_email(email: str) -> str:
    local_part = email.split("@", maxsplit=1)[0].strip()
    if not local_part:
        return "Family"
    first = local_part.replace("_", ".").replace("-", ".").split(".", maxsplit=1)[0]
    return first[:1].upper() + first[1:] if first else "Family"


def _render_no_data(share: ShareContext) -> str:
    """The calm empty state for a link whose owner has no stored history yet."""
    return _env.get_template("caregiver_dashboard.html").render(
        owner_name=share.owner_name,
        viewer_name=share.viewer_name,
        no_data=True,
        calibrating=False,
        status_headline="No patterns to show yet.",
        status_detail=f"Once {share.owner_name} has used their device for a little while, "
        "their steadiness trend will appear here.",
        last_updated="Waiting for saved data",
        groups=[],
        trend=None,
        baseline_usable_days=0,
        usable_day_count=0,
        calibration_percent=0,
    )


def _render_dashboard(share: ShareContext, model: DashboardModel) -> str:
    template = _env.get_template("caregiver_dashboard.html")
    last_point = model.overall_steadiness[-1] if model.overall_steadiness else None
    usable_day_count = min(model.usable_day_count, model.baseline_usable_days)
    calibration_percent = (
        round((usable_day_count / model.baseline_usable_days) * 100)
        if model.baseline_usable_days > 0
        else 0
    )
    return template.render(
        owner_name=share.owner_name,
        viewer_name=share.viewer_name,
        no_data=False,
        calibrating=model.calibrating,
        status_headline=(
            f"Learning {share.owner_name}'s rhythm — day {usable_day_count} of {model.baseline_usable_days}"
            if model.calibrating
            else model.status.headline
            if model.status
            else "No trend to show yet."
        ),
        status_detail=(
            f"{share.owner_name}'s personal baseline is still being learned from their own activity. "
            "Trends appear once enough usable days are collected."
            if model.calibrating
            else _caregiver_status_detail(
                share.owner_name, model.status.detail if model.status else ""
            )
        ),
        last_updated=str(last_point.date) if last_point is not None else "Waiting for saved data",
        groups=model.groups,
        trend=_build_trend_view(model),
        baseline_usable_days=model.baseline_usable_days,
        usable_day_count=usable_day_count,
        calibration_percent=calibration_percent,
    )


def _caregiver_status_detail(name: str, detail: str) -> str:
    """Keep the shared dashboard status while removing confusing second-person phrasing."""

    return (
        detail.replace("Your everyday patterns", f"{name}'s everyday patterns")
        .replace("your usual baseline", f"{name}'s usual baseline")
        .replace("your usual self", "their usual self")
        .replace("your own activity", "their own activity")
    )


def _build_trend_view(model: DashboardModel) -> TrendView | None:
    points = model.overall_steadiness[-TREND_DAYS:]
    scored_values = [point.composite_z for point in points if point.composite_z is not None]
    if not scored_values:
        return None

    chart_width = TREND_WIDTH - TREND_PADDING_LEFT - TREND_PADDING_RIGHT
    chart_height = TREND_HEIGHT - TREND_PADDING_TOP - TREND_PADDING_BOTTOM
    normal_band = _lenient_normal_range_band(model.overall_steadiness)
    min_value = min(normal_band["min"], -1.45, *scored_values)
    max_value = max(normal_band["max"], 1.55, *scored_values)
    value_range = max_value - min_value or 1.0

    def x_for_index(index: int) -> float:
        return round(
            TREND_PADDING_LEFT + (chart_width * index) / max(1, len(points) - 1),
            2,
        )

    def y_for_value(value: float) -> float:
        return round(
            TREND_PADDING_TOP + chart_height * (1 - (value - min_value) / value_range),
            2,
        )

    point_views: list[TrendPointView] = []
    segments: list[TrendSegmentView] = []
    segment: list[str] = []
    segment_recent = False

    def is_recent_change(point: object) -> bool:
        composite_z = getattr(point, "composite_z", None)
        tier = getattr(point, "tier", 0)
        return composite_z is not None and (tier > 0 or composite_z > normal_band["max"])

    def push_segment() -> None:
        if len(segment) > 1:
            segments.append(TrendSegmentView(points=" ".join(segment), recent=segment_recent))

    scored_point_views: list[ScoredTrendPointView] = []
    for index, point in enumerate(points):
        if point.composite_z is None:
            push_segment()
            segment = []
            segment_recent = False
            continue
        x = x_for_index(index)
        y = y_for_value(point.composite_z)
        point_view = TrendPointView(date=point.date.isoformat(), tier=point.tier, x=x, y=y)
        point_views.append(point_view)
        scored_point_views.append(ScoredTrendPointView(point=point, index=index, view=point_view))
        coordinate = f"{x},{y}"
        point_recent = is_recent_change(point)
        if segment and point_recent != segment_recent:
            previous = segment[-1]
            push_segment()
            segment = [previous, coordinate]
            segment_recent = point_recent
            continue
        if not segment:
            segment_recent = point_recent
        segment.append(coordinate)
    push_segment()

    ticks: list[dict[str, float | str]] = []
    tick_y = TREND_HEIGHT - TREND_PADDING_BOTTOM + 32
    if len(points) <= 45:
        for index in range(0, len(points), 7):
            ticks.append(
                {"x": x_for_index(index), "y": tick_y, "label": _short_date(points[index].date)}
            )
    else:
        last_month = ""
        for index, point in enumerate(points):
            month = point.date.isoformat()[:7]
            if month != last_month:
                ticks.append({"x": x_for_index(index), "y": tick_y, "label": month})
                last_month = month

    band_y = y_for_value(normal_band["max"])
    band_height = round(y_for_value(normal_band["min"]) - band_y, 2)
    last_scored = scored_point_views[-1] if scored_point_views else None
    first_recent = next(
        (entry for entry in scored_point_views if is_recent_change(entry.point)),
        None,
    )
    projection = None
    recent_zone = None
    if last_scored is not None and first_recent is not None:
        composite_z = last_scored.point.composite_z
        assert composite_z is not None
        projection = TrendProjectionView(
            x1=last_scored.view.x,
            y1=last_scored.view.y,
            x2=TREND_WIDTH - TREND_PADDING_RIGHT,
            y2=y_for_value(min(max_value, composite_z + 0.85)),
        )
        recent_x = x_for_index(first_recent.index)
        recent_zone = TrendRecentZoneView(
            x=recent_x,
            width=round(TREND_WIDTH - TREND_PADDING_RIGHT - recent_x, 2),
        )

    return TrendView(
        points=point_views,
        segments=segments,
        band_y=band_y,
        band_height=band_height,
        usual_y=y_for_value(0),
        high_grid_y=y_for_value(1.45),
        low_grid_y=y_for_value(-1.2),
        normal_label_y=round(band_y + 13, 2),
        ticks=ticks,
        projection=projection,
        recent_zone=recent_zone,
    )


def _lenient_normal_range_band(points: list[SteadinessPoint]) -> dict[str, float]:
    steady_values = [
        point.composite_z
        for point in points
        if point.composite_z is not None and point.tier == 0 and point.composite_z <= 1
    ][-120:]
    values = (
        steady_values
        or [point.composite_z for point in points if point.composite_z is not None][-120:]
    )
    if not values:
        return {"min": -1.0, "max": 1.0}
    raw_min = min(values)
    raw_max = max(values)
    leniency = max(0.35, (raw_max - raw_min) * 0.3)
    return {"min": round(raw_min - leniency, 2), "max": round(raw_max + leniency, 2)}


def _short_date(value: object) -> str:
    text = value.isoformat() if hasattr(value, "isoformat") else str(value)
    parts = text.split("-")
    return f"{parts[1]}/{parts[2]}" if len(parts) == 3 else text


@router.get("/caregiver/{token}", response_class=HTMLResponse)
def read_caregiver_dashboard(
    token: str,
    session: SessionDep,
    settings: SettingsDep,
) -> HTMLResponse:
    """Render the read-only caregiver dashboard for a valid magic-link token.

    Unknown, expired, or revoked tokens all return the same calm "link isn't active" page
    with a 404 — the response never reveals whether a token ever existed.

    The view is computed by the same shared drift-detector-v2 replay that backs the
    user's own dashboard, so both audiences provably see the same result. A history
    still inside the calibration window renders the no-data state: no tier or drift
    language is shown before the personal baseline is learned.
    """
    grant = verify_token(get_caregiver_access_store(settings), raw_token=token)
    if grant is None:
        logger.info("caregiver_link_rejected")
        inactive = _env.get_template("caregiver_link_inactive.html").render()
        return HTMLResponse(content=inactive, status_code=404)

    share = _share_context(grant.user_id, settings)
    rows: list[DailyFeatureVectorRow] = list_daily_feature_vectors(session, grant.user_id)
    if not rows:
        return HTMLResponse(content=_render_no_data(share), status_code=200)

    computation = build_dashboard_model(requests_from_rows(rows), load_detection_config())
    logger.info("caregiver_dashboard_served", extra={"user_id": grant.user_id})
    rendered = _render_dashboard(share, computation.model)
    return HTMLResponse(content=rendered, status_code=200)
