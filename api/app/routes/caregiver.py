from __future__ import annotations

import logging
from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.responses import HTMLResponse
from sqlalchemy.orm import Session

from app.config import Settings
from app.dashboard.model import DashboardModel, build_dashboard_model, requests_from_rows
from app.db.models import DailyFeatureVector as DailyFeatureVectorRow
from app.db.repositories import list_daily_feature_vectors
from app.dependencies import get_db_session, get_settings
from app.detection.config import load_detection_config
from app.detection.types import DetectionResult, Tier
from app.notifications.caregiver_access import get_caregiver_access_store, verify_token
from app.notifications.caregivers import get_caregiver_directory
from app.notifications.renderer import FEATURE_GROUP_LABELS, _env

logger = logging.getLogger(__name__)

router = APIRouter(tags=["caregiver"])
SessionDep = Annotated[Session, Depends(get_db_session)]
SettingsDep = Annotated[Settings, Depends(get_settings)]

# Recent-weeks trend length (one dot per stored day).
TREND_DAYS = 21
KEY_SIGNAL_GROUPS = ("keystroke", "mouse", "linguistic")

# Third-person variants of the dashboard status copy ({name} is the monitored
# person); the user dashboard carries the second-person copy for the same tier.
_STATUS_COPY: dict[Tier, tuple[str, str]] = {
    Tier.TIER_0: (
        "Things look steady.",
        "{name}'s everyday patterns are close to their usual self.",
    ),
    Tier.TIER_1: (
        "A small shift worth noting.",
        "A few patterns have wobbled a little recently. Often this is nothing — "
        "worth a gentle check-in.",
    ),
    Tier.TIER_2: (
        "A sustained change worth a conversation.",
        "Several patterns have stayed different from {name}'s usual baseline for a while. "
        "This isn't a diagnosis, but it may be worth a caring conversation.",
    ),
}


def _build_signal_cards(result: DetectionResult | None) -> list[dict[str, str]]:
    cards: list[dict[str, str]] = []
    for group in KEY_SIGNAL_GROUPS:
        label = FEATURE_GROUP_LABELS[group]
        is_watch = result is not None and result.feature_group_drift_status.get(group, False)
        status = "Watch" if is_watch else "Steady" if result is not None else "Not enough data"
        tone = "watch" if is_watch else "steady" if result is not None else "nodata"
        cards.append(
            {
                "label": label,
                "status": status,
                "tone": tone,
                "icon": _signal_icon(group),
            }
        )
    return cards


def _signal_icon(group: str) -> str:
    return {
        "keystroke": "kbd",
        "mouse": "mouse",
        "linguistic": "pen",
    }.get(group, "dot")


def _display_name(user_id: str, settings: Settings) -> str:
    try:
        mapping = get_caregiver_directory(settings).get(user_id)
    except Exception:  # a directory outage must not break the read-only view
        mapping = None
    return mapping.display_name if mapping is not None else "your person"


def _render_no_data(name: str) -> str:
    """The calm empty state: no stored history yet, or a still-calibrating baseline."""
    return _env.get_template("caregiver_dashboard.html").render(
        display_name=name,
        status_headline="No patterns to show yet.",
        status_detail=f"Once {name} has used their device for a little while, "
        "their steadiness trend will appear here.",
        drifting_labels=[],
        signal_cards=_build_signal_cards(None),
        trend=[],
    )


def _render_dashboard(name: str, model: DashboardModel, result: DetectionResult) -> str:
    headline, detail = _STATUS_COPY[result.tier]
    labels = [group.label for group in model.groups if group.drifting]
    trend = [point.tier for point in model.overall_steadiness[-TREND_DAYS:]]
    template = _env.get_template("caregiver_dashboard.html")
    return template.render(
        display_name=name,
        status_headline=headline,
        status_detail=detail.format(name=name),
        drifting_labels=labels,
        signal_cards=_build_signal_cards(result),
        trend=trend,
    )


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

    name = _display_name(grant.user_id, settings)
    rows: list[DailyFeatureVectorRow] = list_daily_feature_vectors(session, grant.user_id)
    if not rows:
        return HTMLResponse(content=_render_no_data(name), status_code=200)

    computation = build_dashboard_model(requests_from_rows(rows), load_detection_config())
    if computation.model.calibrating:
        return HTMLResponse(content=_render_no_data(name), status_code=200)

    logger.info("caregiver_dashboard_served", extra={"user_id": grant.user_id})
    rendered = _render_dashboard(name, computation.model, computation.latest_result)
    return HTMLResponse(content=rendered, status_code=200)
