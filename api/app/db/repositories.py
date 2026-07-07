from __future__ import annotations

from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import DailyFeatureVector, FeatureGroups


class DailyFeatureVectorInput:
    def __init__(
        self,
        *,
        user_id: str,
        device_id: str,
        vector_date: date,
        schema_version: str,
        feature_groups: FeatureGroups,
        usable_day: bool,
        session_count: int,
        source: str,
    ) -> None:
        self.user_id = user_id
        self.device_id = device_id
        self.vector_date = vector_date
        self.schema_version = schema_version
        self.feature_groups = feature_groups
        self.usable_day = usable_day
        self.session_count = session_count
        self.source = source


def upsert_daily_feature_vector(
    session: Session,
    vector: DailyFeatureVectorInput,
) -> DailyFeatureVector:
    existing = session.scalar(
        select(DailyFeatureVector).where(
            DailyFeatureVector.user_id == vector.user_id,
            DailyFeatureVector.date == vector.vector_date,
        )
    )

    if existing is None:
        existing = DailyFeatureVector(
            user_id=vector.user_id,
            device_id=vector.device_id,
            date=vector.vector_date,
            schema_version=vector.schema_version,
            feature_groups=vector.feature_groups,
            usable_day=vector.usable_day,
            session_count=vector.session_count,
            source=vector.source,
        )
        session.add(existing)
    else:
        existing.device_id = vector.device_id
        existing.schema_version = vector.schema_version
        existing.feature_groups = vector.feature_groups
        existing.usable_day = vector.usable_day
        existing.session_count = vector.session_count
        existing.source = vector.source

    session.commit()
    session.refresh(existing)
    return existing


def get_latest_daily_feature_vector(
    session: Session,
    user_id: str,
) -> DailyFeatureVector | None:
    return session.scalar(
        select(DailyFeatureVector)
        .where(DailyFeatureVector.user_id == user_id)
        .order_by(DailyFeatureVector.date.desc(), DailyFeatureVector.updated_at.desc())
        .limit(1)
    )


def list_daily_feature_vectors(
    session: Session,
    user_id: str,
) -> list[DailyFeatureVector]:
    """Return a user's stored daily vectors in chronological order.

    Used by the self-status readback to replay the personal detection stream. One
    row per local date (the ingest upsert enforces this), so date-ascending order
    reproduces the sequence the streaming detector expects.
    """
    return list(
        session.scalars(
            select(DailyFeatureVector)
            .where(DailyFeatureVector.user_id == user_id)
            .order_by(DailyFeatureVector.date.asc())
        )
    )
