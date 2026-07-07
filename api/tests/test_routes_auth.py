from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.main import create_app
from app.notifications.caregivers import InMemoryCaregiverDirectory
from app.routes.caregivers import _caregiver_directory


def _client() -> TestClient:
    app = create_app()
    settings = Settings(email_provider="mailpit", database_url="", auth_session_ttl_hours=24)
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[_caregiver_directory] = lambda: InMemoryCaregiverDirectory()
    return TestClient(app)


def _signup(client: TestClient, email: str = "user-auth@example.com") -> dict[str, object]:
    response = client.post(
        "/v1/auth/signup",
        json={
            "email": email,
            "password": "correct horse battery staple",
            "display_name": "Mum",
        },
    )
    assert response.status_code == 201
    return response.json()


@pytest.mark.api
@pytest.mark.security
def test_signup_signin_login_and_me_issue_bearer_sessions() -> None:
    client = _client()
    signup_body = _signup(client, "signup-flow@example.com")
    token = signup_body["access_token"]

    me_response = client.get("/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_response.status_code == 200
    assert me_response.json()["email"] == "signup-flow@example.com"

    signin_response = client.post(
        "/v1/auth/signin",
        json={"email": "SIGNUP-FLOW@example.com", "password": "correct horse battery staple"},
    )
    assert signin_response.status_code == 200
    assert signin_response.json()["token_type"] == "bearer"

    login_response = client.post(
        "/v1/auth/login",
        json={"email": "signup-flow@example.com", "password": "correct horse battery staple"},
    )
    assert login_response.status_code == 200
    assert login_response.json()["user"]["display_name"] == "Mum"


@pytest.mark.api
@pytest.mark.security
def test_signup_rejects_duplicate_email() -> None:
    client = _client()
    _signup(client, "duplicate@example.com")

    response = client.post(
        "/v1/auth/signup",
        json={
            "email": "DUPLICATE@example.com",
            "password": "correct horse battery staple",
            "display_name": "Mum",
        },
    )

    assert response.status_code == 409


@pytest.mark.api
@pytest.mark.security
def test_signout_revokes_presented_token() -> None:
    client = _client()
    body = _signup(client, "signout@example.com")
    token = str(body["access_token"])

    signout_response = client.post(
        "/v1/auth/signout",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert signout_response.status_code == 200
    assert signout_response.json() == {"signed_out": True}

    me_response = client.get("/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_response.status_code == 401


@pytest.mark.api
@pytest.mark.security
def test_caregiver_invite_requires_user_auth() -> None:
    client = _client()

    response = client.post(
        "/v1/caregivers/invite",
        json={"caregiver_email": "caregiver@example.com", "display_name": "Mum"},
    )

    assert response.status_code == 401


@pytest.mark.api
@pytest.mark.notifications
def test_authenticated_caregiver_invite_and_revoke_use_current_user() -> None:
    client = _client()
    body = _signup(client, "caregiver-owner@example.com")
    token = str(body["access_token"])
    user_id = body["user"]["user_id"]

    with patch("app.routes.caregivers.send_caregiver_invite") as send_mock:
        invite_response = client.post(
            "/v1/caregivers/invite",
            headers={"Authorization": f"Bearer {token}"},
            json={"caregiver_email": "caregiver@example.com", "display_name": "Mum"},
        )

    assert invite_response.status_code == 200
    invite_body = invite_response.json()
    assert invite_body["accepted"] is True
    assert invite_body["user_id"] == user_id
    assert "magic_link_url" not in invite_body
    send_mock.assert_called_once()

    revoke_response = client.post(
        "/v1/caregivers/revoke",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert revoke_response.status_code == 200
    assert revoke_response.json()["user_id"] == user_id
    assert revoke_response.json()["revoked"] >= 1
