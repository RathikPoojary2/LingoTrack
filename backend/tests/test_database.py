from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, sessionmaker

from app.core.errors import register_exception_handlers
from app.db import session as db_session


def test_engine_creation_does_not_connect():
    # Pointing at an unreachable server must not fail until a query runs.
    engine = db_session.get_engine()
    assert engine.dialect.name == "postgresql"
    assert engine.dialect.driver == "psycopg"


def test_get_db_yields_session_and_closes_it(monkeypatch):
    factory = sessionmaker(bind=create_engine("sqlite://"))
    monkeypatch.setattr(db_session, "get_sessionmaker", lambda: factory)

    gen = db_session.get_db()
    db = next(gen)
    assert isinstance(db, Session)
    assert db.execute(text("select 1")).scalar() == 1

    closed = []
    original_close = db.close
    db.close = lambda: (closed.append(True), original_close())
    gen.close()
    assert closed == [True]


def _app_with_failing_db_route() -> FastAPI:
    app = FastAPI()
    register_exception_handlers(app)

    @app.get("/db-fail")
    def db_fail(db: Session = Depends(db_session.get_db)):
        raise OperationalError("select 1", {}, Exception("password=hunter2 host=secret.neon.tech"))

    @app.get("/boom")
    def boom():
        raise RuntimeError("internal secret detail")

    return app


def test_database_failure_returns_503_without_leaking_details(monkeypatch):
    factory = sessionmaker(bind=create_engine("sqlite://"))
    monkeypatch.setattr(db_session, "get_sessionmaker", lambda: factory)

    client = TestClient(_app_with_failing_db_route(), raise_server_exceptions=False)
    response = client.get("/db-fail")
    assert response.status_code == 503
    assert response.json() == {"detail": "Database temporarily unavailable"}
    assert "hunter2" not in response.text
    assert "neon.tech" not in response.text


def test_unhandled_error_returns_generic_500():
    client = TestClient(_app_with_failing_db_route(), raise_server_exceptions=False)
    response = client.get("/boom")
    assert response.status_code == 500
    assert response.json() == {"detail": "Internal server error"}
    assert "secret" not in response.text
