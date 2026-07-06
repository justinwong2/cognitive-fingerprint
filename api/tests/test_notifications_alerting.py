from datetime import date

import pytest
from fastapi import BackgroundTasks

from app.config import Settings
from app.detection.types import DetectionEpisode, DetectionResult, Tier
from app.notifications.alerting import (
    build_tier2_alert_event,
    schedule_tier2_alert_if_needed,
)
from app.notifications.caregivers import CaregiverMapping, InMemoryCaregiverDirectory
from app.notifications.publisher import publish_tier2_alert

OBSERVED_ON = date(2026, 7, 6)
USER_ID = "usr_demo_001"


def _result(tier: Tier = Tier.TIER_2, *, started_on: date = date(2026, 7, 2)) -> DetectionResult:
    return DetectionResult(
        tier=tier,
        composite_z=3.1,
        drifting_feature_groups=("keystroke", "linguistic"),
        open_episode=DetectionEpisode(
            episode_id="episode-2026-07-02",
            user_id=USER_ID,
            started_on=started_on,
            max_tier=tier,
        ),
    )


def _mapping(consent: bool = True) -> CaregiverMapping:
    return CaregiverMapping(
        user_id=USER_ID,
        caregiver_email="caregiver@example.test",
        display_name="Mum",
        consent=consent,
        dashboard_url="https://example.test/dashboard",
    )


def _directory(mapping: CaregiverMapping | None) -> InMemoryCaregiverDirectory:
    directory = InMemoryCaregiverDirectory()
    if mapping is not None:
        directory.upsert(mapping)
    return directory


@pytest.mark.notifications
def test_build_event_anchors_dedup_key_to_episode_start() -> None:
    event = build_tier2_alert_event(
        result=_result(),
        user_id=USER_ID,
        observed_on=OBSERVED_ON,
        mapping=_mapping(),
    )

    assert event.dedup_key == "usr_demo_001:tier_2:episode-2026-07-02"
    assert event.signal_labels == ["Typing rhythm", "Writing clarity"]
    assert event.duration_weeks == 1
    assert event.caregiver_email == "caregiver@example.test"


@pytest.mark.notifications
def test_dedup_key_is_stable_as_episode_lengthens() -> None:
    day5 = build_tier2_alert_event(
        result=_result(),
        user_id=USER_ID,
        observed_on=OBSERVED_ON,
        mapping=_mapping(),
    )
    day6 = build_tier2_alert_event(
        result=_result(),
        user_id=USER_ID,
        observed_on=date(2026, 7, 7),
        mapping=_mapping(),
    )

    assert day5.dedup_key == day6.dedup_key == "usr_demo_001:tier_2:episode-2026-07-02"


@pytest.mark.notifications
def test_schedule_returns_false_when_not_tier_2() -> None:
    background_tasks = BackgroundTasks()

    scheduled = schedule_tier2_alert_if_needed(
        result=_result(Tier.TIER_1),
        user_id=USER_ID,
        observed_on=OBSERVED_ON,
        directory=_directory(_mapping()),
        settings=Settings(),
        background_tasks=background_tasks,
    )

    assert scheduled is False
    assert background_tasks.tasks == []


@pytest.mark.notifications
def test_schedule_returns_false_without_caregiver_mapping() -> None:
    background_tasks = BackgroundTasks()

    scheduled = schedule_tier2_alert_if_needed(
        result=_result(),
        user_id=USER_ID,
        observed_on=OBSERVED_ON,
        directory=_directory(None),
        settings=Settings(),
        background_tasks=background_tasks,
    )

    assert scheduled is False
    assert background_tasks.tasks == []


@pytest.mark.notifications
def test_schedule_returns_false_without_consent() -> None:
    background_tasks = BackgroundTasks()

    scheduled = schedule_tier2_alert_if_needed(
        result=_result(),
        user_id=USER_ID,
        observed_on=OBSERVED_ON,
        directory=_directory(_mapping(consent=False)),
        settings=Settings(),
        background_tasks=background_tasks,
    )

    assert scheduled is False
    assert background_tasks.tasks == []


@pytest.mark.notifications
def test_schedule_queues_publish_when_consented() -> None:
    background_tasks = BackgroundTasks()

    scheduled = schedule_tier2_alert_if_needed(
        result=_result(),
        user_id=USER_ID,
        observed_on=OBSERVED_ON,
        directory=_directory(_mapping()),
        settings=Settings(),
        background_tasks=background_tasks,
    )

    assert scheduled is True
    assert len(background_tasks.tasks) == 1
    task = background_tasks.tasks[0]
    assert task.func is publish_tier2_alert
    assert task.kwargs["event"].dedup_key == "usr_demo_001:tier_2:episode-2026-07-02"
