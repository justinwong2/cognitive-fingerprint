import logging
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from functools import lru_cache
from threading import Lock
from typing import Literal, Protocol

from app.config import Settings
from app.notifications.service import EmailSendResult, send_tier2_alert

logger = logging.getLogger(__name__)

AlertRecordStatus = Literal["queued", "sent", "failed"]
AlertPublishStatus = Literal["sent", "duplicate", "failed"]


@dataclass(frozen=True)
class Tier2AlertEvent:
    user_id: str
    caregiver_email: str
    dedup_key: str
    display_name: str
    duration_weeks: int
    signal_labels: list[str]
    dashboard_url: str
    tier: str = "tier_2"


@dataclass(frozen=True)
class AlertPublishRecord:
    user_id: str
    tier: str
    dedup_key: str
    status: AlertRecordStatus
    provider: str | None
    error: str | None
    created_at: datetime
    updated_at: datetime
    sent_at: datetime | None = None


@dataclass(frozen=True)
class AlertPublishResult:
    status: AlertPublishStatus
    sent: bool
    provider: str
    error: str | None = None


class AlertDedupRepository(Protocol):
    def reserve(self, event: Tier2AlertEvent) -> bool: ...

    def record_sent(self, event: Tier2AlertEvent, result: EmailSendResult) -> None: ...

    def record_failed(self, event: Tier2AlertEvent, result: EmailSendResult) -> None: ...

    def get(self, dedup_key: str) -> AlertPublishRecord | None: ...


class InMemoryAlertDedupRepository:
    """Temporary dedup store until the Postgres repository lands."""

    def __init__(self) -> None:
        self._records: dict[str, AlertPublishRecord] = {}
        self._lock = Lock()

    def reserve(self, event: Tier2AlertEvent) -> bool:
        now = datetime.now(tz=UTC)
        with self._lock:
            existing = self._records.get(event.dedup_key)
            if existing is not None and existing.status in {"queued", "sent"}:
                return False

            self._records[event.dedup_key] = AlertPublishRecord(
                user_id=event.user_id,
                tier=event.tier,
                dedup_key=event.dedup_key,
                status="queued",
                provider=None,
                error=None,
                created_at=now,
                updated_at=now,
            )
            return True

    def record_sent(self, event: Tier2AlertEvent, result: EmailSendResult) -> None:
        now = datetime.now(tz=UTC)
        with self._lock:
            record = self._records.get(event.dedup_key)
            if record is None:
                record = self._queued_record(event, now)

            self._records[event.dedup_key] = replace(
                record,
                status="sent",
                provider=result.provider,
                error=None,
                updated_at=now,
                sent_at=now,
            )

    def record_failed(self, event: Tier2AlertEvent, result: EmailSendResult) -> None:
        now = datetime.now(tz=UTC)
        with self._lock:
            record = self._records.get(event.dedup_key)
            if record is None:
                record = self._queued_record(event, now)

            self._records[event.dedup_key] = replace(
                record,
                status="failed",
                provider=result.provider,
                error=result.error,
                updated_at=now,
                sent_at=None,
            )

    def get(self, dedup_key: str) -> AlertPublishRecord | None:
        with self._lock:
            return self._records.get(dedup_key)

    @staticmethod
    def _queued_record(event: Tier2AlertEvent, now: datetime) -> AlertPublishRecord:
        return AlertPublishRecord(
            user_id=event.user_id,
            tier=event.tier,
            dedup_key=event.dedup_key,
            status="queued",
            provider=None,
            error=None,
            created_at=now,
            updated_at=now,
        )


_default_dedup_repository = InMemoryAlertDedupRepository()


@lru_cache(maxsize=8)
def _get_postgres_alert_dedup_repository(database_url: str) -> AlertDedupRepository:
    from app.db.alerts import PostgresAlertDedupRepository

    return PostgresAlertDedupRepository(database_url)


def get_alert_dedup_repository(settings: Settings | None = None) -> AlertDedupRepository:
    if settings is not None and settings.database_url:
        return _get_postgres_alert_dedup_repository(settings.database_url)

    return _default_dedup_repository


def publish_tier2_alert(
    *,
    event: Tier2AlertEvent,
    settings: Settings,
    repository: AlertDedupRepository | None = None,
) -> AlertPublishResult:
    """Publish one Tier 2 alert, enforcing dedup before provider delivery."""
    dedup_repository = (
        repository if repository is not None else get_alert_dedup_repository(settings)
    )
    if not dedup_repository.reserve(event):
        logger.info(
            "tier2_alert_dedup_skipped",
            extra={"provider": settings.email_provider, "tier": event.tier},
        )
        return AlertPublishResult(status="duplicate", sent=False, provider=settings.email_provider)

    try:
        result = send_tier2_alert(
            caregiver_email=event.caregiver_email,
            user_id=event.user_id,
            dedup_key=event.dedup_key,
            display_name=event.display_name,
            duration_weeks=event.duration_weeks,
            signal_labels=event.signal_labels,
            dashboard_url=event.dashboard_url,
            settings=settings,
        )
    except Exception:
        # send_tier2_alert is contracted never to raise, but guard anyway: a
        # reserved dedup key must never be left "queued", or it would silently
        # block every future alert for that key. Record failure so retry is allowed.
        # Use a generic message so a caregiver address can never leak via the error.
        logger.warning("tier2_alert_publish_error", extra={"provider": settings.email_provider})
        failure = EmailSendResult(sent=False, provider=settings.email_provider, error="send_error")
        dedup_repository.record_failed(event, failure)
        return AlertPublishResult(
            status="failed", sent=False, provider=settings.email_provider, error="send_error"
        )

    if result.sent:
        dedup_repository.record_sent(event, result)
        return AlertPublishResult(status="sent", sent=True, provider=result.provider)

    dedup_repository.record_failed(event, result)
    return AlertPublishResult(
        status="failed",
        sent=False,
        provider=result.provider,
        error=result.error,
    )
