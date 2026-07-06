from __future__ import annotations

from datetime import date, timedelta

from app.detection.models import DailyFeatureVector, FeatureQuality

# Demo-only synthetic feature values. These are fabricated aggregates used purely to
# drive the detection pipeline for hackathon demos; they never represent a real
# person and must not leak into production paths.
SCHEMA_VERSION = "2026-07-04"

_STABLE_GROUPS: dict[str, dict[str, float]] = {
    "keystroke": {"flight_time_median_ms": 120.0, "typing_speed_keys_per_min": 180.0},
    "linguistic": {"idea_density": 0.42, "semantic_coherence": 0.76},
    "mouse": {"movement_speed_mean": 420.0, "path_efficiency": 0.74},
    "usage": {"active_minutes": 96.0, "session_count": 4.0},
}


def build_daily_vector(
    *,
    user_id: str,
    day: date,
    drift: float = 0.0,
    active_minutes: float | None = None,
    device_id: str = "dev_demo_001",
) -> DailyFeatureVector:
    """Build one synthetic daily vector.

    ``drift`` scales a multi-group shift (typing rhythm, writing clarity, and mouse
    steadiness) so a sustained run of drifting days crosses the Tier 2 threshold.
    ``active_minutes`` overrides usage to model a low-usage holiday/absence day.
    """
    minutes = (
        _STABLE_GROUPS["usage"]["active_minutes"] if active_minutes is None else active_minutes
    )
    feature_groups: dict[str, dict[str, float]] = {
        "keystroke": {
            "flight_time_median_ms": 120.0 + 40.0 * drift,
            "typing_speed_keys_per_min": 180.0 - 40.0 * drift,
        },
        "linguistic": {
            "idea_density": 0.42 - 0.04 * drift,
            "semantic_coherence": 0.76 - 0.04 * drift,
        },
        "mouse": {
            "movement_speed_mean": 420.0 + 60.0 * drift,
            "path_efficiency": 0.74 - 0.10 * drift,
        },
        "usage": {
            "active_minutes": minutes,
            "session_count": 4.0,
        },
    }
    return DailyFeatureVector(
        user_id=user_id,
        device_id=device_id,
        date=day,
        schema_version=SCHEMA_VERSION,
        feature_groups=feature_groups,
        quality=FeatureQuality(usable_day=True, session_count=4, source="synthetic_demo"),
    )


def _consecutive_dates(count: int, end: date) -> list[date]:
    return [end - timedelta(days=count - 1 - index) for index in range(count)]


def build_drift_series(
    *,
    user_id: str,
    baseline_days: int,
    drift_days: int,
    end: date,
) -> list[DailyFeatureVector]:
    """Stable baseline days followed by a sustained multi-signal drift run."""
    total = baseline_days + drift_days
    dates = _consecutive_dates(total, end)
    vectors: list[DailyFeatureVector] = []
    for index, day in enumerate(dates):
        drift = 1.0 if index >= baseline_days else 0.0
        vectors.append(build_daily_vector(user_id=user_id, day=day, drift=drift))
    return vectors


def build_holiday_dip_series(
    *,
    user_id: str,
    baseline_days: int,
    dip_days: int,
    recovery_days: int,
    end: date,
) -> list[DailyFeatureVector]:
    """Stable baseline, a low-usage holiday dip, then recovery to stable usage.

    The dip models absence/travel (very low active minutes), which must be treated as
    missing data rather than cognitive change: it stays Tier 0 and never escalates.
    """
    total = baseline_days + dip_days + recovery_days
    dates = _consecutive_dates(total, end)
    vectors: list[DailyFeatureVector] = []
    for index, day in enumerate(dates):
        if baseline_days <= index < baseline_days + dip_days:
            vectors.append(build_daily_vector(user_id=user_id, day=day, active_minutes=5.0))
        else:
            vectors.append(build_daily_vector(user_id=user_id, day=day))
    return vectors
