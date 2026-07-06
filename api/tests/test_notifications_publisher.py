from unittest.mock import patch

import pytest

from app.config import Settings
from app.notifications.publisher import (
    InMemoryAlertDedupRepository,
    Tier2AlertEvent,
    get_alert_dedup_repository,
    publish_tier2_alert,
)
from app.notifications.service import EmailSendResult


def _event(dedup_key: str = "usr_demo_001:tier_2:2026-W27") -> Tier2AlertEvent:
    return Tier2AlertEvent(
        user_id="usr_demo_001",
        caregiver_email="caregiver@example.test",
        dedup_key=dedup_key,
        display_name="Mum",
        duration_weeks=6,
        signal_labels=["Typing rhythm"],
        dashboard_url="https://example.test/dashboard",
    )


@pytest.mark.notifications
def test_publish_tier2_alert_sends_and_records_success() -> None:
    repository = InMemoryAlertDedupRepository()
    settings = Settings(email_provider="mailpit")

    with patch("app.notifications.publisher.send_tier2_alert") as send_mock:
        send_mock.return_value = EmailSendResult(sent=True, provider="mailpit")

        result = publish_tier2_alert(
            event=_event(),
            settings=settings,
            repository=repository,
        )

    assert result.status == "sent"
    assert result.sent is True
    record = repository.get("usr_demo_001:tier_2:2026-W27")
    assert record is not None
    assert record.status == "sent"


@pytest.mark.notifications
def test_publish_tier2_alert_skips_duplicate_sent_dedup_key() -> None:
    repository = InMemoryAlertDedupRepository()
    settings = Settings(email_provider="mailpit")
    event = _event()

    with patch("app.notifications.publisher.send_tier2_alert") as send_mock:
        send_mock.return_value = EmailSendResult(sent=True, provider="mailpit")

        first = publish_tier2_alert(event=event, settings=settings, repository=repository)
        duplicate = publish_tier2_alert(event=event, settings=settings, repository=repository)

    assert first.status == "sent"
    assert duplicate.status == "duplicate"
    assert duplicate.sent is False
    assert send_mock.call_count == 1


@pytest.mark.notifications
def test_publish_tier2_alert_allows_retry_after_failed_send() -> None:
    repository = InMemoryAlertDedupRepository()
    settings = Settings(email_provider="mailpit")
    event = _event()

    with patch("app.notifications.publisher.send_tier2_alert") as send_mock:
        send_mock.side_effect = [
            EmailSendResult(sent=False, provider="mailpit", error="smtp down"),
            EmailSendResult(sent=True, provider="mailpit"),
        ]

        failed = publish_tier2_alert(event=event, settings=settings, repository=repository)
        retried = publish_tier2_alert(event=event, settings=settings, repository=repository)

    assert failed.status == "failed"
    assert failed.error == "smtp down"
    assert retried.status == "sent"
    assert send_mock.call_count == 2


@pytest.mark.notifications
def test_publish_tier2_alert_does_not_poison_dedup_key_when_send_raises() -> None:
    # Regression: if send_tier2_alert raises after the dedup key is reserved, the
    # record must be marked "failed" (retryable), never left stuck "queued" which
    # would silently block every future alert for that key.
    repository = InMemoryAlertDedupRepository()
    settings = Settings(email_provider="mailpit")
    event = _event()

    with patch("app.notifications.publisher.send_tier2_alert") as send_mock:
        send_mock.side_effect = [
            RuntimeError("provider construction blew up"),
            EmailSendResult(sent=True, provider="mailpit"),
        ]

        first = publish_tier2_alert(event=event, settings=settings, repository=repository)
        record_after_failure = repository.get(event.dedup_key)
        retried = publish_tier2_alert(event=event, settings=settings, repository=repository)

    assert first.status == "failed"
    assert record_after_failure is not None
    assert record_after_failure.status == "failed"
    assert retried.status == "sent"
    assert send_mock.call_count == 2


@pytest.mark.notifications
@pytest.mark.privacy
def test_publish_tier2_alert_never_logs_caregiver_email(
    caplog: pytest.LogCaptureFixture,
) -> None:
    repository = InMemoryAlertDedupRepository()
    settings = Settings(email_provider="mailpit")
    event = _event()
    caplog.set_level("INFO")

    with patch("app.notifications.publisher.send_tier2_alert") as send_mock:
        send_mock.return_value = EmailSendResult(sent=True, provider="mailpit")

        publish_tier2_alert(event=event, settings=settings, repository=repository)
        publish_tier2_alert(event=event, settings=settings, repository=repository)

    assert "caregiver@example.test" not in caplog.text


@pytest.mark.notifications
def test_get_alert_dedup_repository_uses_in_memory_without_database_url() -> None:
    settings = Settings(database_url="")

    repository = get_alert_dedup_repository(settings)

    assert isinstance(repository, InMemoryAlertDedupRepository)


@pytest.mark.notifications
def test_get_alert_dedup_repository_uses_postgres_when_database_url_is_configured() -> None:
    settings = Settings(database_url="postgresql://cf_user:cf_password@localhost:5432/test")
    expected_repository = InMemoryAlertDedupRepository()

    with patch(
        "app.notifications.publisher._get_postgres_alert_dedup_repository",
        return_value=expected_repository,
    ) as get_repository:
        repository = get_alert_dedup_repository(settings)

    assert repository is expected_repository
    get_repository.assert_called_once_with("postgresql://cf_user:cf_password@localhost:5432/test")
