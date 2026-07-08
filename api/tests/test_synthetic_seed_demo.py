from __future__ import annotations

import urllib.error
from datetime import date, timedelta
from io import BytesIO
from statistics import mean
from typing import Any

import pytest

from app.routes.daily_features import DailyFeatureVectorRequest, find_prohibited_field
from app.synthetic.config import load_config
from app.synthetic.seed_demo import (
    DEFAULT_HISTORY_DAYS,
    SEED_DEMO_SOURCE,
    SeedDemoError,
    build_seed_demo_history,
    daily_feature_payload,
    post_daily_feature,
    run_seed_demo,
)


@pytest.fixture
def config():
    return load_config()


@pytest.mark.synthetic
@pytest.mark.unit
def test_seed_demo_stable_history_targets_real_identity_and_ends_yesterday(config) -> None:
    end_date = date(2026, 7, 4)

    days = build_seed_demo_history(
        config,
        scenario="stable",
        user_id="usr_demo_001",
        device_id="dev_real_001",
        end_date=end_date,
    )

    assert 100 <= len(days) < DEFAULT_HISTORY_DAYS
    assert days[0].date == end_date - timedelta(days=DEFAULT_HISTORY_DAYS - 1)
    assert days[-1].date == end_date
    assert all(day.user_id == "usr_demo_001" for day in days)
    assert all(day.device_id == "dev_real_001" for day in days)
    assert all(day.date < date(2026, 7, 5) for day in days)
    assert all(day.quality.usable_day for day in days)
    assert all(day.quality.source == SEED_DEMO_SOURCE for day in days)


@pytest.mark.synthetic
@pytest.mark.unit
def test_seed_demo_holiday_dip_omits_absent_calendar_days(config) -> None:
    end_date = date(2026, 7, 4)

    days = build_seed_demo_history(
        config,
        scenario="holiday-dip",
        user_id="usr_demo_001",
        device_id="dev_real_001",
        end_date=end_date,
    )

    emitted_dates = {day.date for day in days}
    expected_window = {end_date - timedelta(days=offset) for offset in range(DEFAULT_HISTORY_DAYS)}

    assert len(days) < DEFAULT_HISTORY_DAYS
    assert days[-1].date == end_date
    assert expected_window - emitted_dates
    assert all(day.date in expected_window for day in days)


@pytest.mark.synthetic
@pytest.mark.unit
def test_seed_demo_scenarios_share_calendar_gaps_for_idempotent_switching(config) -> None:
    end_date = date(2026, 7, 4)
    stable = build_seed_demo_history(
        config,
        scenario="stable",
        user_id="usr_demo_001",
        device_id="dev_real_001",
        end_date=end_date,
    )
    holiday = build_seed_demo_history(
        config,
        scenario="holiday-dip",
        user_id="usr_demo_001",
        device_id="dev_real_001",
        end_date=end_date,
    )
    drift = build_seed_demo_history(
        config,
        scenario="drift",
        user_id="usr_demo_001",
        device_id="dev_real_001",
        end_date=end_date,
    )

    stable_dates = {day.date for day in stable}
    holiday_dates = {day.date for day in holiday}
    drift_dates = {day.date for day in drift}

    assert stable_dates == holiday_dates == drift_dates
    assert len(stable_dates) < DEFAULT_HISTORY_DAYS
    assert end_date in stable_dates


@pytest.mark.synthetic
@pytest.mark.unit
def test_seed_demo_drift_makes_writing_clarity_decline(config) -> None:
    days = build_seed_demo_history(
        config,
        scenario="drift",
        user_id="usr_demo_001",
        device_id="dev_real_001",
        end_date=date(2026, 7, 4),
    )

    early = days[:30]
    late = days[-30:]

    def metric_mean(window: list[DailyFeatureVectorRequest], metric: str) -> float:
        return mean(float(day.feature_groups["linguistic"][metric]) for day in window)

    assert metric_mean(late, "idea_density_per_10_words") < metric_mean(
        early,
        "idea_density_per_10_words",
    )
    assert metric_mean(late, "mattr") < metric_mean(early, "mattr")
    assert metric_mean(late, "mean_sentence_length_words") < metric_mean(
        early,
        "mean_sentence_length_words",
    )
    assert metric_mean(late, "semantic_coherence_global") < metric_mean(
        early,
        "semantic_coherence_global",
    )
    assert metric_mean(late, "pronoun_noun_ratio") > metric_mean(
        early,
        "pronoun_noun_ratio",
    )
    assert metric_mean(late, "self_correction_rate_per_100_words") > metric_mean(
        early,
        "self_correction_rate_per_100_words",
    )


@pytest.mark.synthetic
@pytest.mark.privacy
@pytest.mark.unit
def test_seed_demo_payloads_use_only_allowed_aggregate_shape(config) -> None:
    days = build_seed_demo_history(
        config,
        scenario="drift",
        user_id="usr_demo_001",
        device_id="dev_real_001",
        end_date=date(2026, 7, 4),
    )

    payload = daily_feature_payload(days[0])

    assert set(payload) == {
        "user_id",
        "device_id",
        "date",
        "schema_version",
        "feature_groups",
        "quality",
    }
    assert find_prohibited_field(payload) is None
    assert DailyFeatureVectorRequest.model_validate(payload).user_id == "usr_demo_001"

    feature_groups = payload["feature_groups"]
    assert isinstance(feature_groups, dict)
    for metrics in feature_groups.values():
        assert isinstance(metrics, dict)
        assert all(isinstance(value, int | float) for value in metrics.values())


@pytest.mark.synthetic
@pytest.mark.integration
def test_seed_demo_posts_each_day_to_real_ingestion_endpoint(config) -> None:
    posted: list[tuple[str, dict[str, Any], str, float]] = []

    def fake_poster(
        url: str,
        payload: dict[str, Any],
        ingestion_secret: str,
        timeout_seconds: float,
    ) -> None:
        posted.append((url, payload, ingestion_secret, timeout_seconds))

    result = run_seed_demo(
        config,
        scenario="stable",
        api_base_url="http://localhost:8000/",
        ingestion_secret="local-dev-secret",
        user_id="usr_demo_001",
        device_id="dev_real_001",
        today=date(2026, 7, 5),
        poster=fake_poster,
        timeout_seconds=3.5,
    )

    assert 100 <= result.posted_count < DEFAULT_HISTORY_DAYS
    assert result.skipped_absent_days == DEFAULT_HISTORY_DAYS - result.posted_count
    assert result.end_date == date(2026, 7, 4)
    assert {url for url, _, _, _ in posted} == {"http://localhost:8000/v1/ingest/daily-features"}
    assert {secret for _, _, secret, _ in posted} == {"local-dev-secret"}
    assert {timeout for _, _, _, timeout in posted} == {3.5}
    assert posted[0][1]["date"] == "2026-03-07"
    assert posted[-1][1]["date"] == "2026-07-04"
    assert len(posted) == result.posted_count
    assert len({payload["date"] for _, payload, _, _ in posted}) == result.posted_count


@pytest.mark.synthetic
@pytest.mark.unit
def test_seed_demo_requires_ingestion_secret(config, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("INGESTION_AUTH_SECRET", raising=False)

    with pytest.raises(SeedDemoError, match="INGESTION_AUTH_SECRET"):
        run_seed_demo(
            config,
            scenario="stable",
            api_base_url="http://localhost:8000",
            ingestion_secret=None,
            user_id="usr_demo_001",
            device_id="dev_real_001",
            today=date(2026, 7, 5),
            poster=lambda *_args, **_kwargs: None,
        )


@pytest.mark.synthetic
@pytest.mark.unit
def test_seed_demo_stops_immediately_on_post_failure(config) -> None:
    attempts = 0

    def failing_poster(
        _url: str,
        _payload: dict[str, Any],
        _ingestion_secret: str,
        _timeout_seconds: float,
    ) -> None:
        nonlocal attempts
        attempts += 1
        raise SeedDemoError("API rejected seeded day with HTTP 401.")

    with pytest.raises(SeedDemoError, match="HTTP 401"):
        run_seed_demo(
            config,
            scenario="stable",
            api_base_url="http://localhost:8000",
            ingestion_secret="wrong-secret",
            user_id="usr_demo_001",
            device_id="dev_real_001",
            today=date(2026, 7, 5),
            poster=failing_poster,
        )

    assert attempts == 1


@pytest.mark.synthetic
@pytest.mark.unit
def test_post_daily_feature_reports_unreachable_api(monkeypatch: pytest.MonkeyPatch) -> None:
    def failing_urlopen(*_args, **_kwargs):  # noqa: ANN002, ANN003, ANN202
        raise urllib.error.URLError("connection refused")

    monkeypatch.setattr("urllib.request.urlopen", failing_urlopen)

    with pytest.raises(SeedDemoError, match="Could not reach API"):
        post_daily_feature(
            "http://localhost:8000/v1/ingest/daily-features",
            {"date": "2026-07-04"},
            "local-dev-secret",
            1.0,
        )


@pytest.mark.synthetic
@pytest.mark.security
@pytest.mark.unit
def test_post_daily_feature_reports_bad_secret_without_leaking_it(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def failing_urlopen(*_args, **_kwargs):  # noqa: ANN002, ANN003, ANN202
        raise urllib.error.HTTPError(
            url="http://localhost:8000/v1/ingest/daily-features",
            code=401,
            msg="Unauthorized",
            hdrs={},
            fp=BytesIO(b"unauthorized"),
        )

    monkeypatch.setattr("urllib.request.urlopen", failing_urlopen)

    with pytest.raises(SeedDemoError) as excinfo:
        post_daily_feature(
            "http://localhost:8000/v1/ingest/daily-features",
            {"date": "2026-07-04"},
            "do-not-leak-me",
            1.0,
        )

    assert "INGESTION_AUTH_SECRET" in str(excinfo.value)
    assert "do-not-leak-me" not in str(excinfo.value)
