"""Seed one demo user's synthetic history through real HTTP ingestion."""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any, Literal, Protocol

from app.routes.daily_features import (
    DailyFeatureQuality,
    DailyFeatureVectorRequest,
    find_prohibited_field,
)
from app.synthetic.config import SyntheticConfig
from app.synthetic.world import COHORT_START_DATE, GeneratedUser, generate_cohorts

SeedDemoScenario = Literal["stable", "holiday-dip", "drift"]

DEFAULT_HISTORY_DAYS = 120
DEFAULT_API_BASE_URL = "https://cognitive-fingerprint.work.gd"
DEFAULT_SEED_USER_ID = "usr_demo_001"
DEFAULT_SEED_DEVICE_ID = "dev_demo_001"
SEED_DEMO_SOURCE = "synthetic_demo"
SEED_DEMO_MASTER_SEEDS: dict[SeedDemoScenario, int] = {
    "stable": 20000,
    "holiday-dip": 20001,
    "drift": 20042,
}
DEMO_DRIFT_LINGUISTIC_DOMAIN_LOADING = 1.15


class SeedDemoError(RuntimeError):
    """Raised when seed-demo cannot produce or upload the requested history."""


class SeedDemoPoster(Protocol):
    """Posts one already validated daily-feature payload to the ingestion endpoint."""

    def __call__(
        self,
        url: str,
        payload: dict[str, Any],
        ingestion_secret: str,
        timeout_seconds: float,
    ) -> None:
        """POST the payload or raise ``SeedDemoError``."""


@dataclass(frozen=True)
class SeedDemoResult:
    """Summary of one seed-demo run."""

    scenario: SeedDemoScenario
    user_id: str
    device_id: str
    start_date: date
    end_date: date
    posted_count: int
    skipped_absent_days: int


def build_seed_demo_history(
    config: SyntheticConfig,
    *,
    scenario: SeedDemoScenario,
    user_id: str,
    device_id: str,
    end_date: date,
    history_days: int = DEFAULT_HISTORY_DAYS,
) -> list[DailyFeatureVectorRequest]:
    """Build one remapped demo history; absent generated days stay omitted."""

    if history_days < 1:
        raise SeedDemoError("seed-demo history_days must be at least 1.")

    demo_config = _scenario_config(config, scenario=scenario, history_days=history_days)
    generated_user = _generate_scenario_user(demo_config, scenario)
    shared_absent_offsets = _shared_absent_offsets(config, history_days=history_days)
    start_date = end_date - timedelta(days=history_days - 1)

    remapped: list[DailyFeatureVectorRequest] = []
    for day in generated_user.days:
        day_offset = (day.date - COHORT_START_DATE).days
        if day_offset >= history_days or day_offset in shared_absent_offsets:
            continue
        remapped.append(
            DailyFeatureVectorRequest(
                user_id=user_id,
                device_id=device_id,
                date=start_date + timedelta(days=day_offset),
                schema_version=day.schema_version,
                feature_groups=day.feature_groups,
                quality=DailyFeatureQuality(
                    usable_day=day.quality.usable_day,
                    session_count=day.quality.session_count,
                    source=SEED_DEMO_SOURCE,
                ),
            )
        )

    return remapped


def daily_feature_payload(day: DailyFeatureVectorRequest) -> dict[str, Any]:
    """Serialize and re-check one seed payload before HTTP upload."""

    payload = day.model_dump(mode="json")
    prohibited_field = find_prohibited_field(payload)
    if prohibited_field is not None:
        raise SeedDemoError(
            f"seed-demo generated a prohibited raw-content field: {prohibited_field}."
        )
    DailyFeatureVectorRequest.model_validate(payload)
    return payload


def run_seed_demo(
    config: SyntheticConfig,
    *,
    scenario: SeedDemoScenario,
    api_base_url: str | None = None,
    ingestion_secret: str | None = None,
    user_id: str = DEFAULT_SEED_USER_ID,
    device_id: str = DEFAULT_SEED_DEVICE_ID,
    today: date | None = None,
    poster: SeedDemoPoster | None = None,
    timeout_seconds: float = 10.0,
) -> SeedDemoResult:
    """Generate a 120-day history ending yesterday and POST it day-by-day."""

    resolved_secret = (
        ingestion_secret
        if ingestion_secret is not None
        else os.getenv(
            "INGESTION_AUTH_SECRET",
            "",
        )
    )
    if not resolved_secret:
        raise SeedDemoError("INGESTION_AUTH_SECRET is required to seed demo history.")

    resolved_base_url = (
        api_base_url
        if api_base_url is not None
        else os.getenv(
            "API_BASE_URL",
            DEFAULT_API_BASE_URL,
        )
    )
    ingest_url = _ingestion_url(resolved_base_url)
    resolved_today = today if today is not None else date.today()
    end_date = resolved_today - timedelta(days=1)
    days = build_seed_demo_history(
        config,
        scenario=scenario,
        user_id=user_id,
        device_id=device_id,
        end_date=end_date,
    )
    post = poster if poster is not None else post_daily_feature

    for day in days:
        post(ingest_url, daily_feature_payload(day), resolved_secret, timeout_seconds)

    return SeedDemoResult(
        scenario=scenario,
        user_id=user_id,
        device_id=device_id,
        start_date=end_date - timedelta(days=DEFAULT_HISTORY_DAYS - 1),
        end_date=end_date,
        posted_count=len(days),
        skipped_absent_days=DEFAULT_HISTORY_DAYS - len(days),
    )


def post_daily_feature(
    url: str,
    payload: dict[str, Any],
    ingestion_secret: str,
    timeout_seconds: float,
) -> None:
    """POST one payload to the API using only the documented ingestion route."""

    encoded = json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=encoded,
        headers={
            "Authorization": f"Bearer {ingestion_secret}",
            "Content-Type": "application/json",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(request, timeout=timeout_seconds) as response:
            status_code = response.getcode()
            body = response.read()
    except urllib.error.HTTPError as exc:
        body = _decode_body(exc.read())
        if exc.code == 401:
            raise SeedDemoError(
                "API rejected INGESTION_AUTH_SECRET while seeding demo history (HTTP 401)."
            ) from exc
        raise SeedDemoError(
            f"API rejected seeded day {payload.get('date')} with HTTP {exc.code}: {body}"
        ) from exc
    except urllib.error.URLError as exc:
        raise SeedDemoError(f"Could not reach API at {url}: {exc.reason}") from exc
    except OSError as exc:
        raise SeedDemoError(f"Could not reach API at {url}: {exc}") from exc

    if status_code != 202:
        raise SeedDemoError(
            f"API rejected seeded day {payload.get('date')} with HTTP "
            f"{status_code}: {_decode_body(body)}"
        )


def _scenario_config(
    config: SyntheticConfig,
    *,
    scenario: SeedDemoScenario,
    history_days: int,
) -> SyntheticConfig:
    common_updates: dict[str, Any] = {
        "cohort": config.cohort.model_copy(
            update={
                "stable_users": 0,
                "drift_users": 0,
                "confound_users": 0,
                "duration_days": history_days,
            }
        ),
        "presence": config.presence.model_copy(
            update={
                "weekday_rhythm_probability": 0.0,
                "daily_presence_probability": 1.0,
                "weekday_presence_probability": 1.0,
                "weekend_presence_probability": 1.0,
                "random_absence_probability": 0.0,
                "thin_day_probability": 0.0,
            }
        ),
        "outliers": config.outliers.model_copy(update={"probability": 0.0}),
    }

    if scenario == "stable":
        common_updates["cohort"] = config.cohort.model_copy(
            update={
                "stable_users": 1,
                "drift_users": 0,
                "confound_users": 0,
                "duration_days": history_days,
            }
        )
    elif scenario == "drift":
        onset_day = min(max(35, history_days // 2), max(0, history_days - 2))
        ramp_days = max(1, min(42, history_days - onset_day))
        common_updates["cohort"] = config.cohort.model_copy(
            update={
                "stable_users": 0,
                "drift_users": 1,
                "confound_users": 0,
                "duration_days": history_days,
            }
        )
        common_updates["drift"] = config.drift.model_copy(
            update={
                # Demo-only blatant magnitude: the headline eval cohort runs at
                # the design-doc spec (~1.5 sigma), but the hackathon demo needs
                # unmistakable Tier 2 drift on a short timeline.
                "magnitude_sigma": 5.0,
                # Make the user-facing writing-clarity decline visually clear
                # in the seeded demo history. This does not affect tune/report
                # synthetic evaluation, only seed-demo's drift scenario.
                "domain_loadings": {
                    **config.drift.domain_loadings,
                    "linguistic": DEMO_DRIFT_LINGUISTIC_DOMAIN_LOADING,
                },
                "onset_start_day": onset_day,
                "onset_end_day": onset_day,
                "ramp_min_days": ramp_days,
                "ramp_max_days": ramp_days,
            }
        )
    elif scenario == "holiday-dip":
        start_day = min(max(30, history_days // 2), max(0, history_days - 30))
        duration_days = max(1, min(10, history_days - start_day - 14))
        common_updates["cohort"] = config.cohort.model_copy(
            update={
                "stable_users": 0,
                "drift_users": 0,
                "confound_users": 1,
                "duration_days": history_days,
            }
        )
        common_updates["confounds"] = config.confounds.model_copy(
            update={
                "holiday": config.confounds.holiday.model_copy(
                    update={
                        "start_min_day": start_day,
                        "start_max_day": start_day,
                        "duration_min_days": duration_days,
                        "duration_max_days": duration_days,
                        "thin_probability": 0.60,
                    }
                )
            }
        )
    else:
        raise SeedDemoError(f"Unsupported seed-demo scenario: {scenario}.")

    return config.model_copy(update=common_updates)


def _generate_scenario_user(config: SyntheticConfig, scenario: SeedDemoScenario) -> GeneratedUser:
    cohorts = generate_cohorts(config, master_seed=SEED_DEMO_MASTER_SEEDS[scenario])
    if scenario == "stable":
        return cohorts.stable[0]
    if scenario == "drift":
        return cohorts.drift[0]
    if scenario == "holiday-dip":
        return cohorts.confound[0]
    raise SeedDemoError(f"Unsupported seed-demo scenario: {scenario}.")


def _shared_absent_offsets(config: SyntheticConfig, *, history_days: int) -> frozenset[int]:
    """Use one shared missing-data calendar so scenario switching leaves no stale rows."""

    holiday_config = _scenario_config(config, scenario="holiday-dip", history_days=history_days)
    holiday_user = _generate_scenario_user(holiday_config, "holiday-dip")
    emitted_offsets = {
        (day.date - COHORT_START_DATE).days
        for day in holiday_user.days
        if (day.date - COHORT_START_DATE).days < history_days
    }
    return frozenset(range(history_days)) - emitted_offsets


def _ingestion_url(api_base_url: str) -> str:
    base = api_base_url.strip().rstrip("/")
    if not base:
        raise SeedDemoError("API_BASE_URL is required to seed demo history.")
    return f"{base}/v1/ingest/daily-features"


def _decode_body(body: bytes) -> str:
    text = body.decode("utf-8", errors="replace").strip()
    if not text:
        return "<empty response>"
    return text[:300]
