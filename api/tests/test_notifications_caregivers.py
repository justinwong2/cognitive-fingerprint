from unittest.mock import patch

import pytest

from app.config import Settings
from app.notifications.caregivers import (
    CaregiverMapping,
    InMemoryCaregiverDirectory,
    get_caregiver_directory,
)


def _mapping(consent: bool = True) -> CaregiverMapping:
    return CaregiverMapping(
        user_id="usr_demo_001",
        caregiver_email="caregiver@example.test",
        display_name="Mum",
        consent=consent,
        dashboard_url="https://example.test/dashboard",
    )


@pytest.mark.notifications
def test_upsert_then_get_round_trips_and_stamps_timestamps() -> None:
    directory = InMemoryCaregiverDirectory()

    stored = directory.upsert(_mapping())

    assert stored.created_at is not None
    assert stored.updated_at is not None
    fetched = directory.get("usr_demo_001")
    assert fetched is not None
    assert fetched.caregiver_email == "caregiver@example.test"
    assert fetched.consent is True


@pytest.mark.notifications
def test_upsert_preserves_created_at_and_updates_consent() -> None:
    directory = InMemoryCaregiverDirectory()
    first = directory.upsert(_mapping(consent=False))

    second = directory.upsert(_mapping(consent=True))

    assert second.created_at == first.created_at
    assert second.consent is True


@pytest.mark.notifications
def test_get_returns_none_for_unknown_user() -> None:
    assert InMemoryCaregiverDirectory().get("nobody") is None


@pytest.mark.notifications
def test_get_caregiver_directory_uses_in_memory_without_database_url() -> None:
    directory = get_caregiver_directory(Settings(database_url=""))

    assert isinstance(directory, InMemoryCaregiverDirectory)


@pytest.mark.notifications
def test_get_caregiver_directory_uses_postgres_when_database_url_is_configured() -> None:
    settings = Settings(database_url="postgresql://cf_user:cf_password@localhost:5432/test")
    expected = InMemoryCaregiverDirectory()

    with patch(
        "app.notifications.caregivers._get_postgres_caregiver_directory",
        return_value=expected,
    ) as get_repository:
        directory = get_caregiver_directory(settings)

    assert directory is expected
    get_repository.assert_called_once_with("postgresql://cf_user:cf_password@localhost:5432/test")
