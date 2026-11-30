from fastapi.testclient import TestClient

from app.main import create_app


def test_health_returns_ok():
    with TestClient(create_app()) as client:
        response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_health_does_not_touch_database():
    # DATABASE_URL points at a non-existent server; /health must still succeed.
    with TestClient(create_app()) as client:
        assert client.get("/health").status_code == 200


def test_unknown_route_returns_404():
    with TestClient(create_app()) as client:
        assert client.get("/nope").status_code == 404
