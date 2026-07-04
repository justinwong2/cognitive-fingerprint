from fastapi.testclient import TestClient

from app import __version__
from app.main import create_app


def test_health_endpoint_reports_service_status() -> None:
    client = TestClient(create_app())

    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "cognitive-fingerprint-api",
        "version": __version__,
    }
