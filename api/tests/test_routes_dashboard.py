"""Contract tests for GET /v1/users/{user_id}/dashboard (M4 slice 5.2).

Seeds real demo histories through the documented ingestion route, then asserts
the dashboard endpoint surfaces that stored data as the shared dashboard model.
"""

from __future__ import annotations

from datetime import date

import pytest
from fastapi.testclient import TestClient

from app.synthetic.config import load_config as load_synthetic_config
from app.synthetic.seed_demo import DEFAULT_SEED_DEVICE_ID, build_seed_demo_history

USER_ID = "usr_demo_001"

EXPECTED_TOP_LEVEL_KEYS = {
    "user_id",
    "calibrating",
    "usable_day_count",
    "baseline_usable_days",
    "tier",
    "status",
    "groups",
    "overall_steadiness",
    "monthly_trend_proxy",
    "caregiver_disclosure",
}


def _seed_history(client: TestClient, headers: dict[str, str], scenario: str) -> int:
    vectors = build_seed_demo_history(
        load_synthetic_config(),
        scenario=scenario,
        user_id=USER_ID,
        device_id=DEFAULT_SEED_DEVICE_ID,
        end_date=date(2026, 7, 6),
        history_days=120,
    )
    for vector in vectors:
        response = client.post(
            "/v1/ingest/daily-features",
            json=vector.model_dump(mode="json"),
            headers=headers,
        )
        assert response.status_code == 202
    return len(vectors)


@pytest.mark.api
def test_dashboard_returns_404_without_history(api_client: TestClient) -> None:
    response = api_client.get(f"/v1/users/{USER_ID}/dashboard")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"


@pytest.mark.api
@pytest.mark.detection
def test_dashboard_surfaces_seeded_drift_history(
    api_client: TestClient, auth_headers: dict[str, str]
) -> None:
    seeded_count = _seed_history(api_client, auth_headers, scenario="drift")

    response = api_client.get(f"/v1/users/{USER_ID}/dashboard")

    assert response.status_code == 200
    body = response.json()
    assert set(body) == EXPECTED_TOP_LEVEL_KEYS
    assert body["user_id"] == USER_ID
    assert body["calibrating"] is False
    assert body["baseline_usable_days"] == 42
    assert 0 < body["usable_day_count"] <= seeded_count
    assert body["tier"] == "tier_2"
    assert body["status"]["headline"] == "A sustained change across a few signals."

    drifting = {group["key"]: group["drifting"] for group in body["groups"]}
    assert drifting["keystroke"] is True
    labels = {group["key"]: group["label"] for group in body["groups"]}
    assert labels == {
        "keystroke": "Typing rhythm",
        "mouse": "Mouse steadiness",
        "linguistic": "Writing clarity",
        "usage": "Routine shape",
    }
    # The multisignal-excluded usage group renders last (muted in the UI).
    assert body["groups"][-1]["key"] == "usage"

    # One point per stored day, chronological, matching what was seeded.
    points = body["overall_steadiness"]
    assert len(points) == seeded_count
    dates = [point["date"] for point in points]
    assert dates == sorted(dates)
    # Calibration days are unscored (null); post-baseline days carry real scores.
    assert points[0]["composite_z"] is None
    assert any(isinstance(point["composite_z"], float) for point in points)
    assert points[-1]["tier"] == 2

    proxy = body["monthly_trend_proxy"]
    assert proxy["label"] == "Monthly trend proxy"
    assert proxy["scored_day_count"] > 0
    assert isinstance(proxy["proxy_z"], float)
    assert [group["key"] for group in proxy["groups"]] == [
        "keystroke",
        "mouse",
        "linguistic",
    ]
    assert "Routine shape" in proxy["usage_note"]
    assert "diagnosis" not in proxy["interpretation"].lower()

    # No caregiver registered, so nothing was shared.
    assert body["caregiver_disclosure"] == {"shared": False, "display_name": None}


@pytest.mark.api
@pytest.mark.detection
def test_dashboard_stays_calm_after_holiday_dip(
    api_client: TestClient, auth_headers: dict[str, str]
) -> None:
    _seed_history(api_client, auth_headers, scenario="holiday-dip")

    response = api_client.get(f"/v1/users/{USER_ID}/dashboard")

    assert response.status_code == 200
    body = response.json()
    assert body["tier"] == "tier_0"
    assert body["status"]["headline"] == "Things look steady."
    assert all(group["drifting"] is False for group in body["groups"])
