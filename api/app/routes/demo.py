import logging

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field

from app.config import Settings, get_settings
from app.notifications.publisher import Tier2AlertEvent, publish_tier2_alert

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/v1/demo", tags=["demo"])


class SendTier2AlertRequest(BaseModel):
    caregiver_email: EmailStr
    user_id: str = Field(default="usr_demo_001", max_length=100)
    dedup_key: str | None = Field(default=None, max_length=200)
    display_name: str = Field(default="Mum", max_length=100)
    duration_weeks: int = Field(default=6, ge=1, le=52)
    signal_labels: list[str] = Field(
        default_factory=lambda: ["Typing rhythm", "Mouse steadiness", "Writing clarity"]
    )
    dashboard_url: str = Field(default="https://cognitive-fingerprint.local/dashboard/demo")


class SendTier2AlertResponse(BaseModel):
    accepted: bool
    provider: str
    dedup_key: str


def _require_demo_enabled(settings: Settings = Depends(get_settings)) -> None:
    if not (settings.demo_mode and settings.feature_demo_drift):
        raise HTTPException(status_code=404, detail="Not found")


def _demo_dedup_key(payload: SendTier2AlertRequest) -> str:
    return payload.dedup_key or f"{payload.user_id}:tier_2:demo"


@router.post(
    "/send-tier2-alert",
    response_model=SendTier2AlertResponse,
    dependencies=[Depends(_require_demo_enabled)],
)
def send_tier2_alert_demo(
    payload: SendTier2AlertRequest,
    background_tasks: BackgroundTasks,
    settings: Settings = Depends(get_settings),
) -> SendTier2AlertResponse:
    """Demo/test-only trigger for the Tier 2 caregiver alert email.

    Schedules delivery through the same publisher seam real detection-triggered
    alerts will call once stored user/caregiver/detection state exists.
    """
    dedup_key = _demo_dedup_key(payload)
    event = Tier2AlertEvent(
        user_id=payload.user_id,
        caregiver_email=str(payload.caregiver_email),
        dedup_key=dedup_key,
        display_name=payload.display_name,
        duration_weeks=payload.duration_weeks,
        signal_labels=payload.signal_labels,
        dashboard_url=payload.dashboard_url,
    )
    background_tasks.add_task(
        publish_tier2_alert,
        event=event,
        settings=settings,
    )
    logger.info(
        "demo_tier2_alert_accepted",
        extra={"provider": settings.email_provider},
    )
    return SendTier2AlertResponse(
        accepted=True,
        provider=settings.email_provider,
        dedup_key=dedup_key,
    )
