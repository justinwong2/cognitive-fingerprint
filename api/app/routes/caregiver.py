from __future__ import annotations

import logging
from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.responses import HTMLResponse
from sqlalchemy.orm import Session

from app.config import Settings
from app.db.models import DailyFeatureVector as DailyFeatureVectorRow
from app.db.repositories import list_daily_feature_vectors
from app.dependencies import get_db_session, get_settings
from app.detection.config import load_detection_config
from app.detection.detector import DriftDetector
from app.detection.types import DetectionResult, Tier
from app.notifications.caregiver_access import get_caregiver_access_store, verify_token
from app.notifications.caregivers import get_caregiver_directory
from app.notifications.renderer import FEATURE_GROUP_LABELS, _env
from app.routes.daily_features import DailyFeatureVectorRequest, serialize_daily_feature

logger = logging.getLogger(__name__)

router = APIRouter(tags=["caregiver"])
SessionDep = Annotated[Session, Depends(get_db_session)]
SettingsDep = Annotated[Settings, Depends(get_settings)]

# Recent-weeks trend length (one dot per stored day).
TREND_DAYS = 21
KEY_SIGNAL_GROUPS = ("keystroke", "mouse", "linguistic")

_STATUS_COPY: dict[Tier, tuple[str, str]] = {
    Tier.TIER_0: (
        "Things look steady.",
        "{name}'s everyday patterns are close to their usual self.",
    ),
    Tier.TIER_1: (
        "A small shift worth noting.",
        "A few patterns have wobbled a little recently. Often this is nothing - "
        "worth a gentle check-in.",
    ),
    Tier.TIER_2: (
        "A sustained pattern is worth a conversation.",
        "This view shows changes in patterns over time. Use it as a starting point "
        "for open, supportive conversations.",
    ),
}


def _to_request(row: DailyFeatureVectorRow) -> DailyFeatureVectorRequest:
    return DailyFeatureVectorRequest.model_validate(serialize_daily_feature(row))


def _run_detection(rows: list[DailyFeatureVectorRow]) -> tuple[DetectionResult, list[int]]:
    """Replay the personal detection stream; return the latest result and a recent trend."""
    detector = DriftDetector(load_detection_config())
    results = [detector.observe_day(_to_request(row)) for row in rows]
    trend = [int(result.tier) for result in results[-TREND_DAYS:]]
    return results[-1], trend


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


def _render_dashboard(user_id: str, settings: Settings, rows: list[DailyFeatureVectorRow]) -> str:
    name = _display_name(user_id, settings)
    result, trend = _run_detection(rows)
    headline, detail = _STATUS_COPY[result.tier]
    labels = [
        FEATURE_GROUP_LABELS[group]
        for group in result.drifting_feature_groups
        if group in FEATURE_GROUP_LABELS
    ]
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
    """
    grant = verify_token(get_caregiver_access_store(settings), raw_token=token)
    if grant is None:
        logger.info("caregiver_link_rejected")
        inactive = _env.get_template("caregiver_link_inactive.html").render()
        return HTMLResponse(content=inactive, status_code=404)

    rows = list_daily_feature_vectors(session, grant.user_id)
    if not rows:
        # Access is valid but there's no history yet; show the steady/no-data view.
        name = _display_name(grant.user_id, settings)
        headline, detail = _STATUS_COPY[Tier.TIER_0]
        empty = _env.get_template("caregiver_dashboard.html").render(
            display_name=name,
            status_headline="No patterns to show yet.",
            status_detail=f"Once {name} has used their device for a little while, "
            "their steadiness trend will appear here.",
            drifting_labels=[],
            signal_cards=_build_signal_cards(None),
            trend=[],
        )
        return HTMLResponse(content=empty, status_code=200)

    logger.info("caregiver_dashboard_served", extra={"user_id": grant.user_id})
    return HTMLResponse(content=_render_dashboard(grant.user_id, settings, rows), status_code=200)
