from collections.abc import Generator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


@pytest.fixture
def ingestion_secret() -> str:
    return "test-ingestion-secret"


@pytest.fixture
def api_client(tmp_path: Path, ingestion_secret: str) -> Generator[TestClient]:
    settings = Settings(
        app_env="local",
        database_url=f"sqlite+pysqlite:///{tmp_path / 'daily_features.db'}",
        ingestion_auth_secret=ingestion_secret,
        log_level="warning",
    )

    with TestClient(create_app(settings=settings)) as client:
        yield client


@pytest.fixture
def auth_headers(ingestion_secret: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {ingestion_secret}"}


@pytest.fixture
def valid_daily_feature_payload() -> dict[str, object]:
    return {
        "user_id": "usr_demo_001",
        "device_id": "dev_demo_001",
        "date": "2026-07-04",
        "schema_version": "2026-07-04",
        "feature_groups": {
            "keystroke": {
                "flight_time_median_ms": 120.0,
                "flight_time_iqr_ms": 40.0,
                "hold_time_median_ms": 80.0,
                "hold_time_iqr_ms": 20.0,
                "typing_speed_keys_per_min": 180.0,
                "backspace_rate_per_100_keys": 4.5,
                "pause_rate_per_100_keys": 3.0,
            },
            "mouse": {
                "movement_speed_mean": 420.0,
                "movement_speed_variability": 110.0,
                "pause_count": 22,
                "movement_count": 480,
            },
            "usage": {
                "active_minutes": 96.0,
                "session_count": 4,
                "session_length_mean_minutes": 24.0,
            },
        },
        "quality": {
            "usable_day": True,
            "session_count": 4,
            "source": "synthetic_demo",
        },
    }
