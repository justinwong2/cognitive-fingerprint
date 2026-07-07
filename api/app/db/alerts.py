from datetime import UTC, datetime

import psycopg
from psycopg.rows import dict_row

from app.db.dsn import to_psycopg_dsn
from app.notifications.publisher import AlertPublishRecord, Tier2AlertEvent
from app.notifications.service import EmailSendResult

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS alert_events (
    id BIGSERIAL PRIMARY KEY,
    user_id TEXT NOT NULL,
    tier TEXT NOT NULL,
    dedup_key TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK (status IN ('queued', 'sent', 'failed')),
    provider TEXT,
    error TEXT,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    sent_at TIMESTAMPTZ
);
"""


class PostgresAlertDedupRepository:
    """Postgres-backed alert dedup and send-state repository."""

    def __init__(self, database_url: str) -> None:
        self._database_url = to_psycopg_dsn(database_url)
        self.ensure_schema()

    def ensure_schema(self) -> None:
        with psycopg.connect(self._database_url) as connection:
            connection.execute(SCHEMA_SQL)

    def reserve(self, event: Tier2AlertEvent) -> bool:
        now = datetime.now(tz=UTC)
        with psycopg.connect(self._database_url) as connection:
            row = connection.execute(
                """
                INSERT INTO alert_events (
                    user_id, tier, dedup_key, status, provider, error,
                    created_at, updated_at, sent_at
                )
                VALUES (%s, %s, %s, 'queued', NULL, NULL, %s, %s, NULL)
                ON CONFLICT (dedup_key) DO UPDATE
                    SET status = 'queued',
                        provider = NULL,
                        error = NULL,
                        updated_at = EXCLUDED.updated_at,
                        sent_at = NULL
                    WHERE alert_events.status = 'failed'
                RETURNING dedup_key
                """,
                (
                    event.user_id,
                    event.tier,
                    event.dedup_key,
                    now,
                    now,
                ),
            ).fetchone()
            return row is not None

    def record_sent(self, event: Tier2AlertEvent, result: EmailSendResult) -> None:
        now = datetime.now(tz=UTC)
        with psycopg.connect(self._database_url) as connection:
            connection.execute(
                """
                UPDATE alert_events
                SET status = 'sent',
                    provider = %s,
                    error = NULL,
                    updated_at = %s,
                    sent_at = %s
                WHERE dedup_key = %s
                """,
                (result.provider, now, now, event.dedup_key),
            )

    def record_failed(self, event: Tier2AlertEvent, result: EmailSendResult) -> None:
        now = datetime.now(tz=UTC)
        with psycopg.connect(self._database_url) as connection:
            connection.execute(
                """
                UPDATE alert_events
                SET status = 'failed',
                    provider = %s,
                    error = %s,
                    updated_at = %s,
                    sent_at = NULL
                WHERE dedup_key = %s
                """,
                (result.provider, result.error, now, event.dedup_key),
            )

    def get(self, dedup_key: str) -> AlertPublishRecord | None:
        with psycopg.connect(self._database_url, row_factory=dict_row) as connection:
            row = connection.execute(
                """
                SELECT user_id, tier, dedup_key, status, provider, error,
                       created_at, updated_at, sent_at
                FROM alert_events
                WHERE dedup_key = %s
                """,
                (dedup_key,),
            ).fetchone()

        if row is None:
            return None

        return AlertPublishRecord(
            user_id=str(row["user_id"]),
            tier=str(row["tier"]),
            dedup_key=str(row["dedup_key"]),
            status=row["status"],
            provider=row["provider"],
            error=row["error"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
            sent_at=row["sent_at"],
        )
