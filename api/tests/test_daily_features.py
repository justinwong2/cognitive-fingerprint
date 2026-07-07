from copy import deepcopy

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.db.models import DailyFeatureVector


@pytest.mark.api
def test_ingest_accepts_and_readback_returns_daily_feature_vector(
    api_client: TestClient,
    auth_headers: dict[str, str],
    valid_daily_feature_payload: dict[str, object],
) -> None:
    ingest_response = api_client.post(
        "/v1/ingest/daily-features",
        headers=auth_headers,
        json=valid_daily_feature_payload,
    )

    assert ingest_response.status_code == 202
    assert ingest_response.json() == {
        "status": "accepted",
        "user_id": "usr_demo_001",
        "date": "2026-07-04",
    }

    readback_response = api_client.get("/v1/users/usr_demo_001/daily-features/latest")

    assert readback_response.status_code == 200
    assert readback_response.json() == {
        "user_id": "usr_demo_001",
        "daily_feature": valid_daily_feature_payload,
    }


@pytest.mark.api
@pytest.mark.privacy
@pytest.mark.parametrize(
    "prohibited_field",
    [
        "text",
        "raw_text",
        "keys",
        "key_sequence",
        "mouse_coordinates",
        "window_title",
        "document_name",
    ],
)
def test_ingest_rejects_prohibited_raw_fields(
    api_client: TestClient,
    auth_headers: dict[str, str],
    valid_daily_feature_payload: dict[str, object],
    prohibited_field: str,
) -> None:
    payload = deepcopy(valid_daily_feature_payload)
    payload[prohibited_field] = "sensitive sentinel"

    response = api_client.post(
        "/v1/ingest/daily-features",
        headers=auth_headers,
        json=payload,
    )

    assert response.status_code == 422
    body = response.json()
    assert body["error"]["code"] == "validation_error"
    assert body["error"]["message"] == "The request could not be processed."
    assert "sensitive sentinel" not in str(body)


@pytest.mark.security
@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Authorization": "Bearer wrong-secret"},
    ],
)
def test_ingest_rejects_missing_or_invalid_bearer_secret_without_leaking_detail(
    api_client: TestClient,
    valid_daily_feature_payload: dict[str, object],
    headers: dict[str, str],
) -> None:
    response = api_client.post(
        "/v1/ingest/daily-features",
        headers={**headers, "X-Request-ID": "req_auth_test"},
        json=valid_daily_feature_payload,
    )

    assert response.status_code == 401
    assert response.json() == {
        "error": {
            "code": "unauthorized",
            "message": "A valid ingestion credential is required.",
            "request_id": "req_auth_test",
        }
    }
    assert "wrong-secret" not in response.text
    assert "test-ingestion-secret" not in response.text
    assert "Traceback" not in response.text


@pytest.mark.api
def test_ingest_upserts_daily_feature_vector_by_user_and_date(
    api_client: TestClient,
    auth_headers: dict[str, str],
    valid_daily_feature_payload: dict[str, object],
) -> None:
    first_response = api_client.post(
        "/v1/ingest/daily-features",
        headers=auth_headers,
        json=valid_daily_feature_payload,
    )
    assert first_response.status_code == 202

    updated_payload = deepcopy(valid_daily_feature_payload)
    updated_payload["device_id"] = "dev_demo_002"
    feature_groups = updated_payload["feature_groups"]
    assert isinstance(feature_groups, dict)
    keystroke = feature_groups["keystroke"]
    assert isinstance(keystroke, dict)
    keystroke["typing_speed_keys_per_min"] = 205.0

    second_response = api_client.post(
        "/v1/ingest/daily-features",
        headers=auth_headers,
        json=updated_payload,
    )
    assert second_response.status_code == 202

    database = api_client.app.state.database
    with database.session_factory() as session:
        row_count = session.scalar(select(func.count()).select_from(DailyFeatureVector))

    assert row_count == 1

    readback_response = api_client.get("/v1/users/usr_demo_001/daily-features/latest")
    assert readback_response.status_code == 200
    daily_feature = readback_response.json()["daily_feature"]
    assert daily_feature["device_id"] == "dev_demo_002"
    assert daily_feature["feature_groups"]["keystroke"]["typing_speed_keys_per_min"] == 205.0


@pytest.mark.api
def test_read_daily_feature_history_returns_chronological_numeric_vectors(
    api_client: TestClient,
    auth_headers: dict[str, str],
    valid_daily_feature_payload: dict[str, object],
) -> None:
    newer_payload = deepcopy(valid_daily_feature_payload)
    newer_payload["date"] = "2026-07-05"
    feature_groups = newer_payload["feature_groups"]
    assert isinstance(feature_groups, dict)
    usage = feature_groups["usage"]
    assert isinstance(usage, dict)
    usage["active_minutes"] = 120

    for payload in [newer_payload, valid_daily_feature_payload]:
        response = api_client.post(
            "/v1/ingest/daily-features",
            headers=auth_headers,
            json=payload,
        )
        assert response.status_code == 202

    history_response = api_client.get("/v1/users/usr_demo_001/daily-features")

    assert history_response.status_code == 200
    body = history_response.json()
    assert body["user_id"] == "usr_demo_001"
    assert body["daily_features"] == [valid_daily_feature_payload, newer_payload]
