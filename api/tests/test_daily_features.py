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
def test_latest_detection_status_reports_missing_configured_metrics(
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

    response = api_client.get("/v1/users/usr_demo_001/detection/latest")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "unavailable"
    assert body["tier"] == "tier_0"
    assert body["feature_cusum_threshold"] == 85.0
    assert "usage.routine_variability" in body["missing_metrics"]


@pytest.mark.api
def test_latest_detection_status_replays_stored_history_until_baseline_ready(
    api_client: TestClient,
    auth_headers: dict[str, str],
) -> None:
    payload = _complete_detection_payload("2026-07-04")

    ingest_response = api_client.post(
        "/v1/ingest/daily-features",
        headers=auth_headers,
        json=payload,
    )
    assert ingest_response.status_code == 202

    response = api_client.get("/v1/users/usr_demo_001/detection/latest")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "collecting_baseline"
    assert body["observed_on"] == "2026-07-04"
    assert body["tier"] == "tier_0"
    assert body["baseline_usable_days"] == 21
    assert body["usable_days_observed"] == 1
    assert body["composite_cusum_threshold"] == 250.0
    assert body["feature_cusum_threshold"] == 85.0
    assert body["missing_metrics"] == []


def _complete_detection_payload(vector_date: str) -> dict[str, object]:
    return {
        "user_id": "usr_demo_001",
        "device_id": "dev_demo_001",
        "date": vector_date,
        "schema_version": "2026-07-04",
        "feature_groups": {
            "keystroke": {
                "flight_time_median_ms": 120.0,
                "flight_time_iqr_ms": 40.0,
                "hold_time_median_ms": 80.0,
                "hold_time_iqr_ms": 20.0,
                "typing_speed_keys_per_min": 180.0,
                "backspace_rate_per_100_keys": 4.5,
                "pause_rate_per_100_keys": 3.0,
            },
            "mouse": {
                "movement_speed_mean": 420.0,
                "movement_speed_variability": 110.0,
                "path_efficiency": 0.74,
                "pause_count": 22,
                "pause_duration_mean_ms": 850.0,
                "click_rate_per_min": 3.2,
                "movement_count": 480,
            },
            "usage": {
                "active_minutes": 96.0,
                "session_count": 4,
                "session_length_mean_minutes": 24.0,
                "routine_variability": 0.0,
            },
        },
        "quality": {
            "usable_day": True,
            "session_count": 4,
            "source": "captured_local",
        },
    }
