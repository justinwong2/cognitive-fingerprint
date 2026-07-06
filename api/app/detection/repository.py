from __future__ import annotations

from datetime import UTC, datetime
from functools import lru_cache
from threading import Lock
from typing import Protocol

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from app.config import Settings
from app.detection.models import BaselineStats, DetectionResult, StoredDailyFeatureVector

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS daily_feature_vectors (
    user_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    date DATE NOT NULL,
    schema_version TEXT NOT NULL,
    feature_groups JSONB NOT NULL,
    quality JSONB NOT NULL,
    ingested_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (user_id, date)
);

CREATE TABLE IF NOT EXISTS baseline_stats (
    user_id TEXT PRIMARY KEY,
    schema_version TEXT NOT NULL,
    baseline_start DATE NOT NULL,
    baseline_end DATE NOT NULL,
    usable_days INTEGER NOT NULL,
    feature_means JSONB NOT NULL,
    feature_standard_deviations JSONB NOT NULL,
    cusum_state JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS detection_results (
    user_id TEXT NOT NULL,
    date DATE NOT NULL,
    composite_deviation DOUBLE PRECISION NOT NULL,
    alert_tier TEXT NOT NULL,
    drifting_feature_groups JSONB NOT NULL,
    recovered_confound BOOLEAN NOT NULL,
    plain_language_summary TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (user_id, date)
);
"""


class DetectionRepository(Protocol):
    def save_feature_vector(self, payload: StoredDailyFeatureVector) -> None: ...

    def list_feature_vectors(self, user_id: str) -> list[StoredDailyFeatureVector]: ...

    def get_baseline(self, user_id: str) -> BaselineStats | None: ...

    def save_baseline(self, baseline: BaselineStats) -> None: ...

    def save_detection_result(self, result: DetectionResult) -> None: ...

    def list_detection_results(self, user_id: str) -> list[DetectionResult]: ...


class InMemoryDetectionRepository:
    def __init__(self) -> None:
        self._features: dict[tuple[str, str], StoredDailyFeatureVector] = {}
        self._baselines: dict[str, BaselineStats] = {}
        self._results: dict[tuple[str, str], DetectionResult] = {}
        self._lock = Lock()

    def save_feature_vector(self, payload: StoredDailyFeatureVector) -> None:
        with self._lock:
            self._features[(payload.user_id, payload.date.isoformat())] = payload

    def list_feature_vectors(self, user_id: str) -> list[StoredDailyFeatureVector]:
        with self._lock:
            records = [record for key, record in self._features.items() if key[0] == user_id]
        return sorted(records, key=lambda record: record.date)

    def get_baseline(self, user_id: str) -> BaselineStats | None:
        with self._lock:
            return self._baselines.get(user_id)

    def save_baseline(self, baseline: BaselineStats) -> None:
        with self._lock:
            self._baselines[baseline.user_id] = baseline

    def save_detection_result(self, result: DetectionResult) -> None:
        with self._lock:
            self._results[(result.user_id, result.date.isoformat())] = result

    def list_detection_results(self, user_id: str) -> list[DetectionResult]:
        with self._lock:
            records = [record for key, record in self._results.items() if key[0] == user_id]
        return sorted(records, key=lambda record: record.date)


class PostgresDetectionRepository:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url
        self.ensure_schema()

    def ensure_schema(self) -> None:
        with psycopg.connect(self._database_url) as connection:
            connection.execute(SCHEMA_SQL)

    def save_feature_vector(self, payload: StoredDailyFeatureVector) -> None:
        with psycopg.connect(self._database_url) as connection:
            connection.execute(
                """
                INSERT INTO daily_feature_vectors (
                    user_id, device_id, date, schema_version, feature_groups, quality, ingested_at
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (user_id, date) DO UPDATE
                SET device_id = EXCLUDED.device_id,
                    schema_version = EXCLUDED.schema_version,
                    feature_groups = EXCLUDED.feature_groups,
                    quality = EXCLUDED.quality,
                    ingested_at = EXCLUDED.ingested_at
                """,
                (
                    payload.user_id,
                    payload.device_id,
                    payload.date,
                    payload.schema_version,
                    Jsonb(payload.feature_groups),
                    Jsonb(payload.quality.model_dump()),
                    payload.ingested_at,
                ),
            )

    def list_feature_vectors(self, user_id: str) -> list[StoredDailyFeatureVector]:
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            rows = connection.execute(
                """
                SELECT user_id, device_id, date, schema_version, feature_groups, quality, ingested_at
                FROM daily_feature_vectors
                WHERE user_id = %s
                ORDER BY date
                """,
                (user_id,),
            ).fetchall()
        return [StoredDailyFeatureVector.model_validate(dict(row)) for row in rows]

    def get_baseline(self, user_id: str) -> BaselineStats | None:
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            row = connection.execute(
                """
                SELECT user_id, schema_version, baseline_start, baseline_end, usable_days,
                       feature_means, feature_standard_deviations, cusum_state, updated_at
                FROM baseline_stats
                WHERE user_id = %s
                """,
                (user_id,),
            ).fetchone()
        return None if row is None else BaselineStats.model_validate(dict(row))

    def save_baseline(self, baseline: BaselineStats) -> None:
        with psycopg.connect(self._database_url) as connection:
            connection.execute(
                """
                INSERT INTO baseline_stats (
                    user_id, schema_version, baseline_start, baseline_end, usable_days,
                    feature_means, feature_standard_deviations, cusum_state, updated_at
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (user_id) DO UPDATE
                SET schema_version = EXCLUDED.schema_version,
                    baseline_start = EXCLUDED.baseline_start,
                    baseline_end = EXCLUDED.baseline_end,
                    usable_days = EXCLUDED.usable_days,
                    feature_means = EXCLUDED.feature_means,
                    feature_standard_deviations = EXCLUDED.feature_standard_deviations,
                    cusum_state = EXCLUDED.cusum_state,
                    updated_at = EXCLUDED.updated_at
                """,
                (
                    baseline.user_id,
                    baseline.schema_version,
                    baseline.baseline_start,
                    baseline.baseline_end,
                    baseline.usable_days,
                    Jsonb(baseline.feature_means),
                    Jsonb(baseline.feature_standard_deviations),
                    Jsonb(baseline.cusum_state),
                    baseline.updated_at,
                ),
            )

    def save_detection_result(self, result: DetectionResult) -> None:
        with psycopg.connect(self._database_url) as connection:
            connection.execute(
                """
                INSERT INTO detection_results (
                    user_id, date, composite_deviation, alert_tier, drifting_feature_groups,
                    recovered_confound, plain_language_summary, created_at
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (user_id, date) DO UPDATE
                SET composite_deviation = EXCLUDED.composite_deviation,
                    alert_tier = EXCLUDED.alert_tier,
                    drifting_feature_groups = EXCLUDED.drifting_feature_groups,
                    recovered_confound = EXCLUDED.recovered_confound,
                    plain_language_summary = EXCLUDED.plain_language_summary,
                    created_at = EXCLUDED.created_at
                """,
                (
                    result.user_id,
                    result.date,
                    result.composite_deviation,
                    result.alert_tier,
                    Jsonb(result.drifting_feature_groups),
                    result.recovered_confound,
                    result.plain_language_summary,
                    datetime.now(tz=UTC),
                ),
            )

    def list_detection_results(self, user_id: str) -> list[DetectionResult]:
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            rows = connection.execute(
                """
                SELECT user_id, date, composite_deviation, alert_tier, drifting_feature_groups,
                       recovered_confound, plain_language_summary
                FROM detection_results
                WHERE user_id = %s
                ORDER BY date
                """,
                (user_id,),
            ).fetchall()
        return [DetectionResult.model_validate(dict(row)) for row in rows]


_default_repository = InMemoryDetectionRepository()


@lru_cache(maxsize=8)
def _get_postgres_detection_repository(database_url: str) -> DetectionRepository:
    return PostgresDetectionRepository(database_url)


def get_detection_repository(settings: Settings | None = None) -> DetectionRepository:
    if settings is not None and settings.database_url:
        return _get_postgres_detection_repository(settings.database_url)
    return _default_repository
