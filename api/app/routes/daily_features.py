from __future__ import annotations

import logging
import math
from datetime import date
from typing import Annotated, Any

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy.orm import Session

from app.api_errors import api_error
from app.db.models import DailyFeatureVector, FeatureGroups
from app.db.repositories import (
    DailyFeatureVectorInput,
    get_latest_daily_feature_vector,
    list_daily_feature_vectors,
    upsert_daily_feature_vector,
)
from app.dependencies import get_db_session, require_ingestion_auth

logger = logging.getLogger(__name__)

PROHIBITED_RAW_FIELDS = frozenset(
    {
        "text",
        "raw_text",
        "keys",
        "key_sequence",
        "mouse_coordinates",
        "window_title",
        "document_name",
    }
)

router = APIRouter(prefix="/v1", tags=["daily-features"])
SessionDep = Annotated[Session, Depends(get_db_session)]
IngestionAuthDep = Annotated[None, Depends(require_ingestion_auth)]


class DailyFeatureQuality(BaseModel):
    usable_day: bool
    session_count: int = Field(ge=0)
    source: str = Field(min_length=1, max_length=64)

    model_config = ConfigDict(extra="forbid")


class DailyFeatureVectorRequest(BaseModel):
    user_id: str = Field(min_length=1, max_length=128)
    device_id: str = Field(min_length=1, max_length=128)
    date: date
    schema_version: str = Field(min_length=1, max_length=32)
    feature_groups: FeatureGroups
    quality: DailyFeatureQuality

    model_config = ConfigDict(extra="forbid")

    @model_validator(mode="before")
    @classmethod
    def reject_prohibited_fields(cls, data: Any) -> Any:
        prohibited_field = find_prohibited_field(data)
        if prohibited_field is not None:
            raise ValueError("Payload contains prohibited raw-content field.")
        return data

    @field_validator("feature_groups", mode="before")
    @classmethod
    def require_numeric_feature_groups(cls, value: Any) -> Any:
        if not isinstance(value, dict):
            return value

        for metrics in value.values():
            if not isinstance(metrics, dict):
                raise ValueError("Feature groups must contain metric objects.")
            for metric_value in metrics.values():
                if not is_safe_numeric_metric(metric_value):
                    raise ValueError("Feature metrics must be finite numeric aggregates.")
        return value

    def to_repository_input(self) -> DailyFeatureVectorInput:
        return DailyFeatureVectorInput(
            user_id=self.user_id,
            device_id=self.device_id,
            vector_date=self.date,
            schema_version=self.schema_version,
            feature_groups=self.feature_groups,
            usable_day=self.quality.usable_day,
            session_count=self.quality.session_count,
            source=self.quality.source,
        )


def find_prohibited_field(value: Any) -> str | None:
    if isinstance(value, dict):
        for key, nested_value in value.items():
            if isinstance(key, str) and key in PROHIBITED_RAW_FIELDS:
                return key
            found = find_prohibited_field(nested_value)
            if found is not None:
                return found
    elif isinstance(value, list):
        for item in value:
            found = find_prohibited_field(item)
            if found is not None:
                return found
    return None


def is_safe_numeric_metric(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def serialize_daily_feature(row: DailyFeatureVector) -> dict[str, object]:
    return {
        "user_id": row.user_id,
        "device_id": row.device_id,
        "date": row.date.isoformat(),
        "schema_version": row.schema_version,
        "feature_groups": row.feature_groups,
        "quality": {
            "usable_day": row.usable_day,
            "session_count": row.session_count,
            "source": row.source,
        },
    }


def _persist_detection(session: Session, user_id: str, observed_on: date) -> int | None:
    """Replay the user's stored history through the shipped detector and persist.

    Best-effort relative to ingestion: the daily vector is already committed, so a
    detection or persistence fault is logged coarsely and the ingest still returns
    202 rather than rejecting a valid, privacy-clean payload. Returns the ingested
    day's tier when detection succeeds.

    Imported lazily to avoid a routes<->detection import cycle.
    """
    from app.db.detection_results import upsert_detection_results
    from app.detection.detector_v2 import DETECTOR_NAME
    from app.detection.service import get_detection_config, run_detection_stream

    try:
        rows = list_daily_feature_vectors(session, user_id)
        config = get_detection_config()
        results = run_detection_stream(rows, config)
        upsert_detection_results(
            session,
            user_id=user_id,
            detector_name=DETECTOR_NAME,
            config_hash=config.config_hash(),
            results=results,
        )
    except Exception:
        logger.warning("detection_persist_failed", extra={"user_id": user_id})
        return None

    for result_date, result in results:
        if result_date == observed_on:
            return int(result.tier)
    return None


@router.post(
    "/ingest/daily-features",
    status_code=status.HTTP_202_ACCEPTED,
)
def ingest_daily_features(
    payload: DailyFeatureVectorRequest,
    _auth: IngestionAuthDep,
    session: SessionDep,
) -> dict[str, object]:
    stored = upsert_daily_feature_vector(session, payload.to_repository_input())
    tier = _persist_detection(session, stored.user_id, stored.date)
    response: dict[str, object] = {
        "status": "accepted",
        "user_id": stored.user_id,
        "date": stored.date.isoformat(),
    }
    if tier is not None:
        response["tier"] = f"tier_{tier}"
    return response


@router.get("/users/{user_id}/daily-features/latest")
def read_latest_daily_features(user_id: str, session: SessionDep) -> dict[str, object]:
    stored = get_latest_daily_feature_vector(session, user_id)
    if stored is None:
        raise api_error(
            status.HTTP_404_NOT_FOUND,
            "not_found",
            "No daily feature vector was found for this user.",
        )
    return {"user_id": user_id, "daily_feature": serialize_daily_feature(stored)}


@router.get("/users/{user_id}/daily-features")
def read_daily_feature_history(user_id: str, session: SessionDep) -> dict[str, object]:
    rows = list_daily_feature_vectors(session, user_id)
    return {
        "user_id": user_id,
        "daily_features": [serialize_daily_feature(row) for row in rows],
    }
