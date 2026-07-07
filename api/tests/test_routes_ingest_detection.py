from __future__ import annotations

from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.db.detection_results import get_latest_detection_result
from app.db.models import DailyDetectionResult
from app.routes.daily_features import PROHIBITED_RAW_FIELDS
from app.synthetic.config import load_config as load_synthetic_config
from app.synthetic.seed_demo import DEFAULT_SEED_DEVICE_ID, build_seed_demo_history

USER_ID = "usr_demo_001"


def _seed(client: TestClient, headers: dict[str, str], scenario: str) -> dict[str, object]:
    vectors = build_seed_demo_history(
        load_synthetic_config(),
        scenario=scenario,
        user_id=USER_ID,
        device_id=DEFAULT_SEED_DEVICE_ID,
        end_date=date(2026, 7, 6),
        history_days=120,
    )
    last_body: dict[str, object] = {}
    for vector in vectors:
        response = client.post(
            "/v1/ingest/daily-features",
            json=vector.model_dump(mode="json"),
            headers=headers,
        )
        assert response.status_code == 202
        last_body = response.json()
    return last_body


@pytest.mark.api
@pytest.mark.detection
def test_ingest_persists_tier2_for_drift(
    api_client: TestClient, auth_headers: dict[str, str]
) -> None:
    last_body = _seed(api_client, auth_headers, scenario="drift")

    # The ingest response echoes the newly computed tier for the posted day.
    assert last_body["tier"] == "tier_2"

    database = api_client.app.state.database
    with database.session_factory() as session:
        latest = get_latest_detection_result(session, USER_ID)
        assert latest is not None
        assert latest.tier == 2
        assert latest.detector_name == "drift-detector-v2"


@pytest.mark.api
@pytest.mark.detection
def test_ingest_persists_tier0_for_stable(
    api_client: TestClient, auth_headers: dict[str, str]
) -> None:
    _seed(api_client, auth_headers, scenario="stable")

    database = api_client.app.state.database
    with database.session_factory() as session:
        latest = get_latest_detection_result(session, USER_ID)
        assert latest is not None
        assert latest.tier == 0


@pytest.mark.api
@pytest.mark.detection
def test_persisted_detection_holds_no_raw_fields(
    api_client: TestClient, auth_headers: dict[str, str]
) -> None:
    _seed(api_client, auth_headers, scenario="drift")

    database = api_client.app.state.database
    with database.session_factory() as session:
        rows = list(session.scalars(select(DailyDetectionResult)))

    assert rows
    for row in rows:
        for payload in (
            row.drifting_feature_groups,
            row.feature_group_drift_status,
            row.per_feature_cusum_levels,
        ):
            keys = payload if isinstance(payload, dict) else {str(item) for item in payload}
            assert not (set(keys) & PROHIBITED_RAW_FIELDS)
