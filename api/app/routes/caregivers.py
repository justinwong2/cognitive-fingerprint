from __future__ import annotations

import logging
from datetime import UTC, datetime

from fastapi import APIRouter, BackgroundTasks, Depends
from pydantic import BaseModel, EmailStr, Field

from app.auth import AuthUser, current_user
from app.config import Settings, get_settings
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
from app.notifications.invite import send_caregiver_invite

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/v1/caregivers", tags=["caregivers"])


class InviteCaregiverRequest(BaseModel):
    caregiver_email: EmailStr
    # ``display_name`` is the monitored person's name (used in the invite email and
    # as the dashboard owner label). ``caregiver_name`` is the caregiver's own name,
    # shown as the "viewing as" label on the shared dashboard.
    display_name: str = Field(min_length=1, max_length=100)
    caregiver_name: str = Field(default="", max_length=100)


class InviteCaregiverResponse(BaseModel):
    accepted: bool
    user_id: str
    expires_at: datetime | None


class RevokeCaregiverAccessResponse(BaseModel):
    user_id: str
    revoked: int


def _caregiver_directory(settings: Settings = Depends(get_settings)) -> CaregiverDirectory:
    return get_caregiver_directory(settings)


@router.post("/invite", response_model=InviteCaregiverResponse)
def invite_caregiver(
    payload: InviteCaregiverRequest,
    background_tasks: BackgroundTasks,
    user: AuthUser = Depends(current_user),
    directory: CaregiverDirectory = Depends(_caregiver_directory),
    settings: Settings = Depends(get_settings),
) -> InviteCaregiverResponse:
    raw_token = mint_token()
    now = datetime.now(tz=UTC)
    expires_at = token_expiry(created_at=now, ttl_days=settings.caregiver_token_ttl_days)
    get_caregiver_access_store(settings).create(
        token_hash=hash_token(raw_token),
        user_id=user.user_id,
        expires_at=expires_at,
    )

    magic_link_url = f"{settings.caregiver_base_url.rstrip('/')}/caregiver/{raw_token}"
    directory.upsert(
        CaregiverMapping(
            user_id=user.user_id,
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
    logger.info("caregiver_invited", extra={"user_id": user.user_id})
    return InviteCaregiverResponse(
        accepted=True,
        user_id=user.user_id,
        expires_at=expires_at,
    )


@router.post("/revoke", response_model=RevokeCaregiverAccessResponse)
def revoke_caregiver_access(
    user: AuthUser = Depends(current_user),
    settings: Settings = Depends(get_settings),
) -> RevokeCaregiverAccessResponse:
    revoked = get_caregiver_access_store(settings).revoke_for_user(user.user_id)
    logger.info("caregiver_access_revoked", extra={"user_id": user.user_id, "revoked": revoked})
    return RevokeCaregiverAccessResponse(user_id=user.user_id, revoked=revoked)
