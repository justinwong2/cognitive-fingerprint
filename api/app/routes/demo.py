import logging
from datetime import UTC, datetime

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field

from app.config import Settings, get_settings
from app.detection.config import DetectionConfig, load_detection_config
from app.detection.detector_v2 import DriftDetectorV2
from app.detection.types import DetectionResult, Tier
from app.notifications.alerting import schedule_tier2_alert_if_needed
from app.notifications.caregiver_access import (
    get_caregiver_access_store,
    hash_token,
    mint_token,
    token_expiry,
)
from app.notifications.caregivers import (
    CaregiverDirectory,
    CaregiverMapping,
    get_caregiver_directory,
)
from app.notifications.digest import DigestTier, send_weekly_digest
from app.notifications.invite import send_caregiver_invite
from app.notifications.publisher import Tier2AlertEvent, publish_tier2_alert
from app.routes.daily_features import DailyFeatureVectorRequest
from app.synthetic.config import SyntheticConfig
from app.synthetic.config import load_config as load_synthetic_config
from app.synthetic.seed_demo import (
    DEFAULT_SEED_DEVICE_ID,
    build_seed_demo_history,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/v1/demo", tags=["demo"])


def _require_demo_enabled(settings: Settings = Depends(get_settings)) -> None:
    if not (settings.demo_mode and settings.feature_demo_drift):
        raise HTTPException(status_code=404, detail="Not found")


def _caregiver_directory(settings: Settings = Depends(get_settings)) -> CaregiverDirectory:
    return get_caregiver_directory(settings)


def _detection_config() -> DetectionConfig:
    return load_detection_config()


def _synthetic_config() -> SyntheticConfig:
    return load_synthetic_config()


def _tier_name(tier: Tier) -> str:
    return f"tier_{int(tier)}"


def _observe_demo_history(
    *,
    history: list[DailyFeatureVectorRequest],
    detection_config: DetectionConfig,
) -> list[DetectionResult]:
    # Checkpoint 3 (M3 rework): drift-detector-v2 is the shipped detector; the
    # packaged detection.yaml thresholds live on its evidence scale.
    detector = DriftDetectorV2(detection_config)
    detector.start_user()
    return [detector.observe_day(day) for day in history]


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
    final_tier: str
    tier_sequence: list[str]
    composite_z: float
    alert_scheduled: bool


class InjectHolidayDipRequest(BaseModel):
    user_id: str = Field(default="usr_demo_001", max_length=100)
    baseline_days: int = Field(default=21, ge=14, le=90)
    dip_days: int = Field(default=4, ge=1, le=21)
    recovery_days: int = Field(default=3, ge=0, le=21)


class InjectHolidayDipResponse(BaseModel):
    user_id: str
    days_injected: int
    final_tier: str
    reached_tier_2: bool
    tier_sequence: list[str]


@router.post(
    "/inject-drift",
    response_model=InjectDriftResponse,
    dependencies=[Depends(_require_demo_enabled)],
)
def inject_drift_demo(
    payload: InjectDriftRequest,
    background_tasks: BackgroundTasks,
    directory: CaregiverDirectory = Depends(_caregiver_directory),
    settings: Settings = Depends(get_settings),
    detection_config: DetectionConfig = Depends(_detection_config),
    synthetic_config: SyntheticConfig = Depends(_synthetic_config),
) -> InjectDriftResponse:
    """Fast-forward synthetic sustained multi-signal drift so the demo reaches Tier 2.

    Runs a stable baseline plus a sustained drift run through the real detection
    pipeline, then applies the same Tier 2 auto-trigger as ingestion, so a registered,
    consenting caregiver receives an alert end-to-end. Synthetic data only.
    """
    end = datetime.now(tz=UTC).date()
    history_days = max(120, payload.baseline_days + payload.drift_days)
    vectors = build_seed_demo_history(
        synthetic_config,
        scenario="drift",
        user_id=payload.user_id,
        device_id=DEFAULT_SEED_DEVICE_ID,
        end_date=end,
        history_days=history_days,
    )

    results = _observe_demo_history(history=vectors, detection_config=detection_config)
    tiers = [_tier_name(result.tier) for result in results]

    assert results  # build_seed_demo_history generated at least one vector
    final_result = results[-1]
    final_vector = vectors[-1]
    tier_sequence = tiers[-payload.drift_days :]

    scheduled = schedule_tier2_alert_if_needed(
        result=final_result,
        user_id=payload.user_id,
        observed_on=final_vector.date,
        directory=directory,
        settings=settings,
        background_tasks=background_tasks,
    )

    logger.info(
        "demo_drift_injected",
        extra={
            "user_id": payload.user_id,
            "final_tier": _tier_name(final_result.tier),
            "alert_scheduled": scheduled,
        },
    )
    return InjectDriftResponse(
        user_id=payload.user_id,
        days_injected=len(vectors),
        final_tier=_tier_name(final_result.tier),
        tier_sequence=tier_sequence,
        composite_z=final_result.composite_z,
        alert_scheduled=scheduled,
    )


@router.post(
    "/inject-holiday-dip",
    response_model=InjectHolidayDipResponse,
    dependencies=[Depends(_require_demo_enabled)],
)
def inject_holiday_dip_demo(
    payload: InjectHolidayDipRequest,
    detection_config: DetectionConfig = Depends(_detection_config),
    synthetic_config: SyntheticConfig = Depends(_synthetic_config),
) -> InjectHolidayDipResponse:
    """Fast-forward a temporary low-usage dip that recovers (the no-alarm demo beat).

    Models a holiday/absence: a short low-usage stretch that must be treated as missing
    data, not decline. It never escalates to Tier 2. Synthetic data only.
    """
    end = datetime.now(tz=UTC).date()
    history_days = max(120, payload.baseline_days + payload.dip_days + payload.recovery_days)
    vectors = build_seed_demo_history(
        synthetic_config,
        scenario="holiday-dip",
        user_id=payload.user_id,
        device_id=DEFAULT_SEED_DEVICE_ID,
        end_date=end,
        history_days=history_days,
    )

    results = _observe_demo_history(history=vectors, detection_config=detection_config)
    tiers = [_tier_name(result.tier) for result in results]

    tier_sequence = tiers[-(payload.dip_days + payload.recovery_days) :]
    reached_tier_2 = any(tier == "tier_2" for tier in tiers)
    final_tier = tiers[-1] if tiers else "tier_0"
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


# --------------------------------------------------------------------------------------
# Demo weekly digest email
# --------------------------------------------------------------------------------------


class SendWeeklyDigestRequest(BaseModel):
    user_email: EmailStr
    user_id: str = Field(default="usr_demo_001", max_length=100)
    display_name: str = Field(default="Mum", max_length=100)
    dashboard_url: str = Field(default="https://cognitive-fingerprint.local/dashboard/demo")
    tier: DigestTier = "tier_0"
    duration_weeks: int = Field(default=1, ge=1, le=52)
    signal_labels: list[str] = Field(default_factory=lambda: ["Overall steadiness"])
    caregiver_display_name: str | None = Field(default=None, max_length=100)


class SendWeeklyDigestResponse(BaseModel):
    accepted: bool
    provider: str


@router.post(
    "/send-weekly-digest",
    response_model=SendWeeklyDigestResponse,
    dependencies=[Depends(_require_demo_enabled)],
)
def send_weekly_digest_demo(
    payload: SendWeeklyDigestRequest,
    background_tasks: BackgroundTasks,
    settings: Settings = Depends(get_settings),
) -> SendWeeklyDigestResponse:
    """Demo/test-only trigger for the weekly user consent reminder email."""
    background_tasks.add_task(
        send_weekly_digest,
        user_email=str(payload.user_email),
        display_name=payload.display_name,
        dashboard_url=payload.dashboard_url,
        tier=payload.tier,
        duration_weeks=payload.duration_weeks,
        signal_labels=payload.signal_labels,
        caregiver_display_name=payload.caregiver_display_name,
        settings=settings,
    )
    logger.info(
        "demo_weekly_digest_accepted",
        extra={"provider": settings.email_provider, "user_id": payload.user_id},
    )
    return SendWeeklyDigestResponse(accepted=True, provider=settings.email_provider)


# --------------------------------------------------------------------------------------
# Demo caregiver invite + revoke (magic-link access)
# --------------------------------------------------------------------------------------
# Demo-only seam for the M5 caregiver-access flow: mint a magic-link token, grant the
# caregiver consent, and email the link. Production onboarding must carry real user auth
# (see plan-milestone5.md); this stays gated behind the demo flags.


class InviteCaregiverRequest(BaseModel):
    user_id: str = Field(default="usr_demo_001", max_length=100)
    caregiver_email: EmailStr
    display_name: str = Field(default="Mum", max_length=100)
    caregiver_name: str = Field(default="", max_length=100)


class InviteCaregiverResponse(BaseModel):
    user_id: str
    magic_link_url: str
    accepted: bool


class RevokeCaregiverAccessRequest(BaseModel):
    user_id: str = Field(default="usr_demo_001", max_length=100)


class RevokeCaregiverAccessResponse(BaseModel):
    user_id: str
    revoked: int


@router.post(
    "/invite-caregiver",
    response_model=InviteCaregiverResponse,
    dependencies=[Depends(_require_demo_enabled)],
)
def invite_caregiver_demo(
    payload: InviteCaregiverRequest,
    background_tasks: BackgroundTasks,
    directory: CaregiverDirectory = Depends(_caregiver_directory),
    settings: Settings = Depends(get_settings),
) -> InviteCaregiverResponse:
    """Mint a magic link, grant caregiver consent, and email the link. Synthetic/demo only."""
    raw_token = mint_token()
    now = datetime.now(tz=UTC)
    expires_at = token_expiry(created_at=now, ttl_days=settings.caregiver_token_ttl_days)
    get_caregiver_access_store(settings).create(
        token_hash=hash_token(raw_token),
        user_id=payload.user_id,
        expires_at=expires_at,
    )

    magic_link_url = f"{settings.caregiver_base_url.rstrip('/')}/caregiver/{raw_token}"
    directory.upsert(
        CaregiverMapping(
            user_id=payload.user_id,
            caregiver_email=str(payload.caregiver_email),
            display_name=payload.display_name,
            consent=True,
            dashboard_url=magic_link_url,
            caregiver_name=payload.caregiver_name.strip(),
        )
    )
    background_tasks.add_task(
        send_caregiver_invite,
        caregiver_email=str(payload.caregiver_email),
        display_name=payload.display_name,
        magic_link_url=magic_link_url,
        settings=settings,
    )
    logger.info("demo_caregiver_invited", extra={"user_id": payload.user_id})
    return InviteCaregiverResponse(
        user_id=payload.user_id,
        magic_link_url=magic_link_url,
        accepted=True,
    )


@router.post(
    "/revoke-caregiver-access",
    response_model=RevokeCaregiverAccessResponse,
    dependencies=[Depends(_require_demo_enabled)],
)
def revoke_caregiver_access_demo(
    payload: RevokeCaregiverAccessRequest,
    settings: Settings = Depends(get_settings),
) -> RevokeCaregiverAccessResponse:
    """Soft-revoke all of a user's caregiver access tokens. Synthetic/demo only."""
    revoked = get_caregiver_access_store(settings).revoke_for_user(payload.user_id)
    logger.info(
        "demo_caregiver_access_revoked",
        extra={"user_id": payload.user_id, "revoked": revoked},
    )
    return RevokeCaregiverAccessResponse(user_id=payload.user_id, revoked=revoked)
