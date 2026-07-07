from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import JSON, Boolean, Date, DateTime, Float, Integer, String, UniqueConstraint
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


class DailyDetectionResult(Base):
    """Persisted per-day drift-detection verdict for one user.

    Populated at ingest time by replaying the user's stored daily vectors
    through the shipped streaming detector (``drift-detector-v2``). Stores only
    derived, non-diagnostic aggregates (tier, composite z, per-group drift
    status and CUSUM levels) — never raw features or text — so it stays within
    the cloud privacy boundary in ``docs/DATA_GOVERNANCE.md``.
    """

    __tablename__ = "daily_detection_results"
    __table_args__ = (
        UniqueConstraint("user_id", "date", name="uq_daily_detection_results_user_date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    date: Mapped[date] = mapped_column(Date, index=True, nullable=False)
    detector_name: Mapped[str] = mapped_column(String(64), nullable=False)
    config_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    tier: Mapped[int] = mapped_column(Integer, nullable=False)
    composite_z: Mapped[float] = mapped_column(Float, nullable=False)
    drifting_feature_groups: Mapped[list[str]] = mapped_column(feature_groups_type, nullable=False)
    feature_group_drift_status: Mapped[dict[str, bool]] = mapped_column(
        feature_groups_type, nullable=False
    )
    per_feature_cusum_levels: Mapped[dict[str, float]] = mapped_column(
        feature_groups_type, nullable=False
    )
    open_episode_id: Mapped[str | None] = mapped_column(String(256), nullable=True)
    recovery_reset: Mapped[bool] = mapped_column(Boolean, nullable=False)
    computed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )
