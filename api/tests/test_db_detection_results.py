from __future__ import annotations

from collections.abc import Generator
from datetime import date

import pytest

from app.db.detection_results import (
    get_latest_detection_result,
    list_detection_results,
    upsert_detection_results,
)
from app.db.models import Base
from app.db.session import Database, create_database
from app.detection.types import DetectionEpisode, DetectionResult, Tier

USER_ID = "usr_demo_001"


@pytest.fixture
def database() -> Generator[Database]:
    db = create_database("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(db.engine)
    try:
        yield db
    finally:
        db.close()


def _result(tier: Tier, *, episode_id: str | None = None) -> DetectionResult:
    episode = None
    if episode_id is not None:
        episode = DetectionEpisode(
            episode_id=episode_id,
            user_id=USER_ID,
            started_on=date(2026, 7, 1),
            max_tier=tier,
        )
    return DetectionResult(
        tier=tier,
        composite_z=float(int(tier)),
        feature_group_drift_status={"keystroke": tier is Tier.TIER_2, "mouse": False},
        drifting_feature_groups=("keystroke",) if tier is Tier.TIER_2 else (),
        per_feature_cusum_levels={"keystroke": 5.0, "mouse": 0.0},
        open_episode=episode,
    )


def test_upsert_and_read_roundtrip(database: Database) -> None:
    results = [
        (date(2026, 7, 4), _result(Tier.TIER_0)),
        (date(2026, 7, 5), _result(Tier.TIER_2, episode_id="ep-1")),
    ]
    with database.session_factory() as session:
        upsert_detection_results(
            session,
            user_id=USER_ID,
            detector_name="drift-detector-v2",
            config_hash="hash-a",
            results=results,
        )

    with database.session_factory() as session:
        latest = get_latest_detection_result(session, USER_ID)
        assert latest is not None
        assert latest.date == date(2026, 7, 5)
        assert latest.tier == int(Tier.TIER_2)
        assert latest.drifting_feature_groups == ["keystroke"]
        assert latest.open_episode_id == "ep-1"
        assert latest.detector_name == "drift-detector-v2"

        timeline = list_detection_results(session, USER_ID)
        assert [row.date for row in timeline] == [date(2026, 7, 4), date(2026, 7, 5)]


def test_upsert_is_idempotent_on_reingest(database: Database) -> None:
    day = date(2026, 7, 5)
    with database.session_factory() as session:
        upsert_detection_results(
            session,
            user_id=USER_ID,
            detector_name="drift-detector-v2",
            config_hash="hash-a",
            results=[(day, _result(Tier.TIER_0))],
        )
    # Re-ingest the same day with an updated verdict: one row, refreshed in place.
    with database.session_factory() as session:
        upsert_detection_results(
            session,
            user_id=USER_ID,
            detector_name="drift-detector-v2",
            config_hash="hash-b",
            results=[(day, _result(Tier.TIER_2, episode_id="ep-9"))],
        )

    with database.session_factory() as session:
        timeline = list_detection_results(session, USER_ID)
        assert len(timeline) == 1
        assert timeline[0].tier == int(Tier.TIER_2)
        assert timeline[0].config_hash == "hash-b"
        assert timeline[0].open_episode_id == "ep-9"
