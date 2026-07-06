from datetime import UTC, date, datetime

import pytest
from fastapi import BackgroundTasks

from app.config import Settings
from app.detection.models import BaselineStats, DetectionResult
from app.notifications.alerting import (
    build_tier2_alert_event,
    schedule_tier2_alert_if_needed,
)
from app.notifications.caregivers import CaregiverMapping, InMemoryCaregiverDirectory
from app.notifications.publisher import publish_tier2_alert


def _result(tier: str = "tier_2") -> DetectionResult:
    return DetectionResult(
        user_id="usr_demo_001",
        date=date(2026, 7, 6),
        composite_deviation=3.1,
        alert_tier=tier,  # type: ignore[arg-type]
        drifting_feature_groups=["keystroke", "linguistic"],
        recovered_confound=False,
        plain_language_summary="Several usual patterns have shifted.",
    )


def _baseline(sustained_days: int) -> BaselineStats:
    return BaselineStats(
        user_id="usr_demo_001",
        schema_version="2026-07-04",
        baseline_start=date(2026, 6, 1),
        baseline_end=date(2026, 6, 21),
        usable_days=21,
        feature_means={},
        feature_standard_deviations={},
        cusum_state={"composite": sustained_days},
        updated_at=datetime.now(tz=UTC),
    )


def _mapping(consent: bool = True) -> CaregiverMapping:
    return CaregiverMapping(
        user_id="usr_demo_001",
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
    # 5-day sustained run ending 2026-07-06 => episode started 2026-07-02.
    event = build_tier2_alert_event(result=_result(), baseline=_baseline(5), mapping=_mapping())

    assert event.dedup_key == "usr_demo_001:tier_2:2026-07-02"
    assert event.signal_labels == ["Typing rhythm", "Writing clarity"]
    assert event.duration_weeks == 1
    assert event.caregiver_email == "caregiver@example.test"


@pytest.mark.notifications
def test_dedup_key_is_stable_as_episode_lengthens() -> None:
    day5 = build_tier2_alert_event(result=_result(), baseline=_baseline(5), mapping=_mapping())
    # Same episode one day later: date advances and sustained count advances together,
    # so the anchored key must not change (no repeat email mid-episode).
    result_day6 = _result()
    result_day6 = result_day6.model_copy(update={"date": date(2026, 7, 7)})
    day6 = build_tier2_alert_event(result=result_day6, baseline=_baseline(6), mapping=_mapping())

    assert day5.dedup_key == day6.dedup_key == "usr_demo_001:tier_2:2026-07-02"


@pytest.mark.notifications
def test_schedule_returns_false_when_not_tier_2() -> None:
    background_tasks = BackgroundTasks()

    scheduled = schedule_tier2_alert_if_needed(
        result=_result("tier_1"),
        baseline=_baseline(3),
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
        baseline=_baseline(5),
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
        baseline=_baseline(5),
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
        baseline=_baseline(5),
        directory=_directory(_mapping()),
        settings=Settings(),
        background_tasks=background_tasks,
    )

    assert scheduled is True
    assert len(background_tasks.tasks) == 1
    task = background_tasks.tasks[0]
    assert task.func is publish_tier2_alert
    assert task.kwargs["event"].dedup_key == "usr_demo_001:tier_2:2026-07-02"
