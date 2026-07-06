from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import JSON, Boolean, Date, DateTime, Integer, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.sql import func

FeatureMetricValue = int | float
FeatureGroups = dict[str, dict[str, FeatureMetricValue]]


class Base(DeclarativeBase):
    pass


feature_groups_type = JSON().with_variant(JSONB, "postgresql")


class DailyFeatureVector(Base):
    __tablename__ = "daily_feature_vectors"
    __table_args__ = (
        UniqueConstraint("user_id", "date", name="uq_daily_feature_vectors_user_date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    device_id: Mapped[str] = mapped_column(String(128), nullable=False)
    date: Mapped[date] = mapped_column(Date, index=True, nullable=False)
    schema_version: Mapped[str] = mapped_column(String(32), nullable=False)
    usable_day: Mapped[bool] = mapped_column(Boolean, nullable=False)
    session_count: Mapped[int] = mapped_column(Integer, nullable=False)
    source: Mapped[str] = mapped_column(String(64), nullable=False)
    feature_groups: Mapped[FeatureGroups] = mapped_column(feature_groups_type, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )
