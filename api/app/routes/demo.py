import logging

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field

from app.config import Settings, get_settings
from app.notifications.service import send_tier2_alert

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/v1/demo", tags=["demo"])


class SendTier2AlertRequest(BaseModel):
    caregiver_email: EmailStr
    display_name: str = Field(default="Mum", max_length=100)
    duration_weeks: int = Field(default=6, ge=1, le=52)
    signal_labels: list[str] = Field(
        default_factory=lambda: ["Typing rhythm", "Mouse steadiness", "Writing clarity"]
    )
    dashboard_url: str = Field(default="https://cognitive-fingerprint.local/dashboard/demo")


class SendTier2AlertResponse(BaseModel):
    sent: bool
    provider: str
    error: str | None = None


def _require_demo_enabled(settings: Settings = Depends(get_settings)) -> None:
    if not (settings.demo_mode and settings.feature_demo_drift):
        raise HTTPException(status_code=404, detail="Not found")


@router.post(
    "/send-tier2-alert",
    response_model=SendTier2AlertResponse,
    dependencies=[Depends(_require_demo_enabled)],
)
def send_tier2_alert_demo(
    payload: SendTier2AlertRequest,
    settings: Settings = Depends(get_settings),
) -> SendTier2AlertResponse:
    """Demo/test-only trigger for the Tier 2 caregiver alert email.

    Sends immediately with request-supplied values. Real detection-triggered
    alerts will call app.notifications.service.send_tier2_alert directly with
    values derived from stored user/caregiver/detection state, not this route.
    """
    result = send_tier2_alert(
        caregiver_email=payload.caregiver_email,
        display_name=payload.display_name,
        duration_weeks=payload.duration_weeks,
        signal_labels=payload.signal_labels,
        dashboard_url=payload.dashboard_url,
        settings=settings,
    )
    logger.info(
        "demo_tier2_alert_triggered",
        extra={"sent": result.sent, "provider": result.provider},
    )
    return SendTier2AlertResponse(sent=result.sent, provider=result.provider, error=result.error)
