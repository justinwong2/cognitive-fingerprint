from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, EmailStr, Field

from app.auth import (
    AuthUser,
    DuplicateUserError,
    bearer_scheme,
    current_user,
    get_auth_store,
    hash_password,
    hash_session_token,
    mint_session_token,
    normalize_email,
    session_expiry,
    verify_password,
)
from app.config import Settings, get_settings

router = APIRouter(prefix="/v1/auth", tags=["auth"])


class AuthRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=256)


class SignupRequest(AuthRequest):
    display_name: str = Field(min_length=1, max_length=100)


class AuthUserResponse(BaseModel):
    user_id: str
    email: EmailStr
    display_name: str


class AuthTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_at: datetime
    user: AuthUserResponse


class SignoutResponse(BaseModel):
    signed_out: bool


def _to_user_response(user: AuthUser) -> AuthUserResponse:
    return AuthUserResponse(
        user_id=user.user_id,
        email=user.email,
        display_name=user.display_name,
    )


def _issue_token(*, user: AuthUser, settings: Settings) -> AuthTokenResponse:
    raw_token = mint_session_token()
    now = datetime.now(tz=UTC)
    expires_at = session_expiry(created_at=now, ttl_hours=settings.auth_session_ttl_hours)
    get_auth_store(settings).create_session(
        token_hash=hash_session_token(raw_token),
        user_id=user.user_id,
        expires_at=expires_at,
    )
    return AuthTokenResponse(
        access_token=raw_token,
        expires_at=expires_at,
        user=_to_user_response(user),
    )


@router.post("/signup", response_model=AuthTokenResponse, status_code=201)
def signup(payload: SignupRequest, settings: Settings = Depends(get_settings)) -> AuthTokenResponse:
    store = get_auth_store(settings)
    try:
        user = store.create_user(
            email=normalize_email(str(payload.email)),
            display_name=payload.display_name,
            password_hash=hash_password(payload.password),
        )
    except DuplicateUserError as exc:
        raise HTTPException(status_code=409, detail="Account already exists") from exc
    return _issue_token(user=user, settings=settings)


@router.post("/signin", response_model=AuthTokenResponse)
@router.post("/login", response_model=AuthTokenResponse)
def signin(payload: AuthRequest, settings: Settings = Depends(get_settings)) -> AuthTokenResponse:
    user = get_auth_store(settings).get_user_by_email(str(payload.email))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    return _issue_token(user=user, settings=settings)


@router.post("/signout", response_model=SignoutResponse)
def signout(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    user: AuthUser = Depends(current_user),
    settings: Settings = Depends(get_settings),
) -> SignoutResponse:
    _ = user
    assert credentials is not None
    revoked = get_auth_store(settings).revoke_session(hash_session_token(credentials.credentials))
    return SignoutResponse(signed_out=revoked)


@router.get("/me", response_model=AuthUserResponse)
def me(user: AuthUser = Depends(current_user)) -> AuthUserResponse:
    return _to_user_response(user)
