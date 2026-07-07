from __future__ import annotations

from datetime import date

import pytest
from fastapi.testclient import TestClient

from app.detection.types import DetectionEpisode, DetectionResult, Tier
from app.notifications.caregivers import CaregiverMapping, InMemoryCaregiverDirectory
from app.notifications.disclosure import resolve_disclosure
from app.notifications.publisher import InMemoryAlertDedupRepository
from app.notifications.service import EmailSendResult
from app.synthetic.config import load_config as load_synthetic_config
from app.synthetic.seed_demo import DEFAULT_SEED_DEVICE_ID, build_seed_demo_history

USER_ID = "usr_demo_001"


def _seed_history(client: TestClient, headers: dict[str, str], scenario: str) -> list[dict]:
    vectors = build_seed_demo_history(
        load_synthetic_config(),
        scenario=scenario,
        user_id=USER_ID,
        device_id=DEFAULT_SEED_DEVICE_ID,
        end_date=date(2026, 7, 6),
        history_days=120,
    )
    payloads = [vector.model_dump(mode="json") for vector in vectors]
    for payload in payloads:
        response = client.post(
            "/v1/ingest/daily-features",
            json=payload,
            headers=headers,
        )
        assert response.status_code == 202
    return payloads


@pytest.mark.api
def test_self_status_returns_404_without_history(api_client: TestClient) -> None:
    response = api_client.get(f"/v1/users/{USER_ID}/self-status")

    assert response.status_code == 404


@pytest.mark.api
@pytest.mark.detection
def test_self_status_reports_tier2_after_sustained_drift(
    api_client: TestClient, auth_headers: dict[str, str]
) -> None:
    _seed_history(api_client, auth_headers, scenario="drift")

    response = api_client.get(f"/v1/users/{USER_ID}/self-status")

    assert response.status_code == 200
    body = response.json()
    assert body["tier"] == "tier_2"
    # No caregiver registered, so the user is not told anything was shared.
    assert body["caregiver_disclosure"] == {"shared": False, "display_name": None}


@pytest.mark.api
@pytest.mark.detection
def test_self_status_tolerates_captured_day_missing_configured_metrics(
    api_client: TestClient, auth_headers: dict[str, str]
) -> None:
    """A real captured day can lag the detection config (the desktop does not emit
    semantic coherence yet). The self-view must degrade to a thin day, never 500."""
    payloads = _seed_history(api_client, auth_headers, scenario="drift")

    incomplete = payloads[-1]
    incomplete["date"] = "2026-07-07"
    incomplete["quality"]["source"] = "captured_local"
    del incomplete["feature_groups"]["linguistic"]["semantic_coherence_global"]
    response = api_client.post("/v1/ingest/daily-features", json=incomplete, headers=auth_headers)
    assert response.status_code == 202

    response = api_client.get(f"/v1/users/{USER_ID}/self-status")

    assert response.status_code == 200
    assert response.json()["tier"] == "tier_2"


@pytest.mark.api
@pytest.mark.detection
def test_self_status_stays_tier0_after_holiday_dip(
    api_client: TestClient, auth_headers: dict[str, str]
) -> None:
    _seed_history(api_client, auth_headers, scenario="holiday-dip")

    response = api_client.get(f"/v1/users/{USER_ID}/self-status")

    assert response.status_code == 200
    assert response.json()["tier"] == "tier_0"


def _tier2_result() -> DetectionResult:
    episode = DetectionEpisode(
        episode_id="usr_demo_001:2026-07-01:0",
        user_id=USER_ID,
        started_on=date(2026, 7, 1),
        max_tier=Tier.TIER_2,
    )
    return DetectionResult(
        tier=Tier.TIER_2,
        composite_z=3.1,
        drifting_feature_groups=("keystroke", "mouse"),
        open_episode=episode,
    )


def _mapping(consent: bool) -> CaregiverMapping:
    return CaregiverMapping(
        user_id=USER_ID,
        caregiver_email="caregiver@example.com",
        display_name="Mum",
        consent=consent,
        dashboard_url="https://example.test/dashboard",
    )


@pytest.mark.notifications
def test_disclosure_shared_only_after_email_sent(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.config import Settings
    from app.notifications import disclosure as disclosure_module

    result = _tier2_result()
    mapping = _mapping(consent=True)

    directory = InMemoryCaregiverDirectory()
    directory.upsert(mapping)
    dedup = InMemoryAlertDedupRepository()

    monkeypatch.setattr(disclosure_module, "get_caregiver_directory", lambda _settings: directory)
    monkeypatch.setattr(disclosure_module, "get_alert_dedup_repository", lambda _settings: dedup)

    settings = Settings()
    observed_on = date(2026, 7, 6)

    # Before any email is sent, the user is not told a caregiver was notified.
    before = resolve_disclosure(
        result=result, user_id=USER_ID, observed_on=observed_on, settings=settings
    )
    assert before.shared is False

    # Record a sent alert under the same episode dedup key the endpoint computes.
    event = disclosure_module.build_tier2_alert_event(
        result=result, user_id=USER_ID, observed_on=observed_on, mapping=mapping
    )
    dedup.reserve(event)
    dedup.record_sent(event, EmailSendResult(sent=True, provider="mailpit"))

    after = resolve_disclosure(
        result=result, user_id=USER_ID, observed_on=observed_on, settings=settings
    )
    assert after.shared is True
    assert after.display_name == "Mum"


@pytest.mark.notifications
def test_disclosure_not_shared_without_consent(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.config import Settings
    from app.notifications import disclosure as disclosure_module

    directory = InMemoryCaregiverDirectory()
    directory.upsert(_mapping(consent=False))
    monkeypatch.setattr(disclosure_module, "get_caregiver_directory", lambda _settings: directory)
    monkeypatch.setattr(
        disclosure_module,
        "get_alert_dedup_repository",
        lambda _settings: InMemoryAlertDedupRepository(),
    )

    disclosure = resolve_disclosure(
        result=_tier2_result(),
        user_id=USER_ID,
        observed_on=date(2026, 7, 6),
        settings=Settings(),
    )

    assert disclosure.shared is False
