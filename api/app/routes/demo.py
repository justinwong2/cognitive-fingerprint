import logging
from datetime import UTC, datetime

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field

from app.config import Settings, get_settings
from app.demo.synthetic import build_drift_series, build_holiday_dip_series
from app.detection.models import AlertTier
from app.detection.pipeline import process_daily_features
from app.detection.repository import DetectionRepository, get_detection_repository
from app.notifications.alerting import schedule_tier2_alert_if_needed
from app.notifications.caregivers import (
    CaregiverDirectory,
    CaregiverMapping,
    get_caregiver_directory,
)
from app.notifications.publisher import Tier2AlertEvent, publish_tier2_alert

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/v1/demo", tags=["demo"])


def _require_demo_enabled(settings: Settings = Depends(get_settings)) -> None:
    if not (settings.demo_mode and settings.feature_demo_drift):
        raise HTTPException(status_code=404, detail="Not found")


def _repository(settings: Settings = Depends(get_settings)) -> DetectionRepository:
    return get_detection_repository(settings)


def _caregiver_directory(settings: Settings = Depends(get_settings)) -> CaregiverDirectory:
    return get_caregiver_directory(settings)


# --------------------------------------------------------------------------------------
# Demo caregiver registration
# --------------------------------------------------------------------------------------
# Demo-only seam to populate the user->caregiver map with consent so the Tier 2
# auto-trigger can fire end-to-end. Production onboarding/consent capture is future work
# (see docs/API.md); this endpoint is gated behind the demo flags and must never be an
# unauthenticated consent-write path in production.


class RegisterCaregiverRequest(BaseModel):
    user_id: str = Field(default="usr_demo_001", max_length=100)
    caregiver_email: EmailStr
    display_name: str = Field(default="Mum", max_length=100)
    consent: bool = True
    dashboard_url: str = Field(default="https://cognitive-fingerprint.local/dashboard/demo")


class RegisterCaregiverResponse(BaseModel):
    user_id: str
    consent: bool


@router.post(
    "/register-caregiver",
    response_model=RegisterCaregiverResponse,
    dependencies=[Depends(_require_demo_enabled)],
)
def register_caregiver_demo(
    payload: RegisterCaregiverRequest,
    directory: CaregiverDirectory = Depends(_caregiver_directory),
) -> RegisterCaregiverResponse:
    """Demo/test-only: register (or update) a user's caregiver mapping and consent."""
    stored = directory.upsert(
        CaregiverMapping(
            user_id=payload.user_id,
            caregiver_email=str(payload.caregiver_email),
            display_name=payload.display_name,
            consent=payload.consent,
            dashboard_url=payload.dashboard_url,
        )
    )
    logger.info(
        "demo_caregiver_registered",
        extra={"user_id": stored.user_id, "consent": stored.consent},
    )
    return RegisterCaregiverResponse(user_id=stored.user_id, consent=stored.consent)


# --------------------------------------------------------------------------------------
# Demo drift injection
# --------------------------------------------------------------------------------------


class InjectDriftRequest(BaseModel):
    user_id: str = Field(default="usr_demo_001", max_length=100)
    baseline_days: int = Field(default=21, ge=14, le=90)
    drift_days: int = Field(default=6, ge=1, le=30)


class InjectDriftResponse(BaseModel):
    user_id: str
    days_injected: int
    final_tier: AlertTier
    tier_sequence: list[AlertTier]
    composite_deviation: float
    alert_scheduled: bool


class InjectHolidayDipRequest(BaseModel):
    user_id: str = Field(default="usr_demo_001", max_length=100)
    baseline_days: int = Field(default=21, ge=14, le=90)
    dip_days: int = Field(default=4, ge=1, le=21)
    recovery_days: int = Field(default=3, ge=0, le=21)


class InjectHolidayDipResponse(BaseModel):
    user_id: str
    days_injected: int
    final_tier: AlertTier
    reached_tier_2: bool
    tier_sequence: list[AlertTier]


@router.post(
    "/inject-drift",
    response_model=InjectDriftResponse,
    dependencies=[Depends(_require_demo_enabled)],
)
def inject_drift_demo(
    payload: InjectDriftRequest,
    background_tasks: BackgroundTasks,
    repository: DetectionRepository = Depends(_repository),
    directory: CaregiverDirectory = Depends(_caregiver_directory),
    settings: Settings = Depends(get_settings),
) -> InjectDriftResponse:
    """Fast-forward synthetic sustained multi-signal drift so the demo reaches Tier 2.

    Runs a stable baseline plus a sustained drift run through the real detection
    pipeline, then applies the same Tier 2 auto-trigger as ingestion, so a registered,
    consenting caregiver receives an alert end-to-end. Synthetic data only.
    """
    end = datetime.now(tz=UTC).date()
    vectors = build_drift_series(
        user_id=payload.user_id,
        baseline_days=payload.baseline_days,
        drift_days=payload.drift_days,
        end=end,
    )

    tiers: list[AlertTier] = []
    final_result = None
    final_baseline = None
    for vector in vectors:
        result, updated_baseline = process_daily_features(vector, repository)
        final_result, final_baseline = result, updated_baseline
        tiers.append(result.alert_tier)

    assert final_result is not None  # at least baseline_days + drift_days vectors processed
    tier_sequence = tiers[-payload.drift_days :]

    scheduled = schedule_tier2_alert_if_needed(
        result=final_result,
        baseline=final_baseline,
        directory=directory,
        settings=settings,
        background_tasks=background_tasks,
    )

    logger.info(
        "demo_drift_injected",
        extra={
            "user_id": payload.user_id,
            "final_tier": final_result.alert_tier,
            "alert_scheduled": scheduled,
        },
    )
    return InjectDriftResponse(
        user_id=payload.user_id,
        days_injected=len(vectors),
        final_tier=final_result.alert_tier,
        tier_sequence=tier_sequence,
        composite_deviation=final_result.composite_deviation,
        alert_scheduled=scheduled,
    )


@router.post(
    "/inject-holiday-dip",
    response_model=InjectHolidayDipResponse,
    dependencies=[Depends(_require_demo_enabled)],
)
def inject_holiday_dip_demo(
    payload: InjectHolidayDipRequest,
    repository: DetectionRepository = Depends(_repository),
) -> InjectHolidayDipResponse:
    """Fast-forward a temporary low-usage dip that recovers (the no-alarm demo beat).

    Models a holiday/absence: a short low-usage stretch that must be treated as missing
    data, not decline. It never escalates to Tier 2. Synthetic data only.
    """
    end = datetime.now(tz=UTC).date()
    vectors = build_holiday_dip_series(
        user_id=payload.user_id,
        baseline_days=payload.baseline_days,
        dip_days=payload.dip_days,
        recovery_days=payload.recovery_days,
        end=end,
    )

    tiers: list[AlertTier] = []
    for vector in vectors:
        result, _ = process_daily_features(vector, repository)
        tiers.append(result.alert_tier)

    tier_sequence = tiers[-(payload.dip_days + payload.recovery_days) :]
    reached_tier_2 = any(tier == "tier_2" for tier in tiers)
    final_tier: AlertTier = tiers[-1] if tiers else "tier_0"
    logger.info(
        "demo_holiday_dip_injected",
        extra={"user_id": payload.user_id, "reached_tier_2": reached_tier_2},
    )
    return InjectHolidayDipResponse(
        user_id=payload.user_id,
        days_injected=len(vectors),
        final_tier=final_tier,
        reached_tier_2=reached_tier_2,
        tier_sequence=tier_sequence,
    )


# --------------------------------------------------------------------------------------
# Demo Tier 2 alert email
# --------------------------------------------------------------------------------------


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
    alerts call, but builds the event from request values instead of stored state.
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
