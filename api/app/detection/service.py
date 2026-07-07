"""Shared replay of a user's stored history through the shipped detector.

Both the ingestion route (persist a fresh verdict per ingested day) and the
self-status readback (fallback when no verdict is persisted yet) need to turn a
user's stored ``DailyFeatureVector`` rows into detection results. Centralizing
it here keeps one detector choice — the shipped ``drift-detector-v2`` — instead
of each caller wiring its own, which is how the self-view drifted onto the v1
detector.
"""

from __future__ import annotations

from datetime import date
from functools import lru_cache

from app.db.models import DailyFeatureVector as DailyFeatureVectorRow
from app.detection.config import DetectionConfig, load_detection_config
from app.detection.detector_v2 import DriftDetectorV2
from app.detection.types import DetectionResult
from app.routes.daily_features import DailyFeatureVectorRequest, serialize_daily_feature


@lru_cache(maxsize=1)
def get_detection_config() -> DetectionConfig:
    """Load the file-based detection config once (it is static at runtime)."""

    return load_detection_config()


def row_to_request(row: DailyFeatureVectorRow) -> DailyFeatureVectorRequest:
    """Rehydrate a stored daily vector into the detector's input contract."""

    return DailyFeatureVectorRequest.model_validate(serialize_daily_feature(row))


def run_detection_stream(
    rows: list[DailyFeatureVectorRow],
    config: DetectionConfig | None = None,
) -> list[tuple[date, DetectionResult]]:
    """Replay a user's chronological history and return one verdict per day.

    Rows must be date-ascending (``list_daily_feature_vectors`` guarantees this).
    A fresh detector is used per call, so the result is a deterministic function
    of the stored history and the frozen config — no persisted detector state.
    """

    detector = DriftDetectorV2(config or get_detection_config())
    results: list[tuple[date, DetectionResult]] = []
    for row in rows:
        result = detector.observe_day(row_to_request(row))
        results.append((row.date, result))
    return results
