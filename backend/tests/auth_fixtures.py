"""Fixtures for auth tests: isolated in-memory SQLite database and a fake Google verifier.

These are MOCKED tests: no real Google login and no real Neon database is involved.
"""
import importlib.util
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.deps import get_google_verifier
from app.db.base import Base
from app.db.session import get_db
from app.main import create_app
from app.models import Language, User  # noqa: F401  (registers the models)
from app.services.google_auth import GoogleIdentity, GoogleVerificationUnavailable, InvalidGoogleCredential

_MIGRATION = Path(__file__).resolve().parent.parent / "alembic" / "versions" / "0002_languages_and_learning_settings.py"


def _load_language_seed():
    """Reuse the migration's seed rows so tests exercise exactly the data that ships to Neon."""
    spec = importlib.util.spec_from_file_location("migration_0002", _MIGRATION)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.LANGUAGE_SEED


def _load_new_languages():
    """Migration 0011's added languages (learning candidates: not learnable until their course is seeded)."""
    path = next((_MIGRATION.parent).glob("0011_*.py"))
    spec = importlib.util.spec_from_file_location("migration_0011", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


ALICE = GoogleIdentity(sub="google-sub-alice", email="alice@example.com", name="Alice", picture="https://pic/alice.png")
BOB = GoogleIdentity(sub="google-sub-bob", email="bob@example.com", name="Bob", picture=None)


class FakeGoogleVerifier:
    """Maps fake credential strings to identities; anything else is rejected."""

    def __init__(self):
        self.identities = {"alice-token": ALICE, "bob-token": BOB}
        self.unavailable = False

    def __call__(self, credential: str) -> GoogleIdentity:
        if self.unavailable:
            raise GoogleVerificationUnavailable()
        try:
            return self.identities[credential]
        except KeyError:
            raise InvalidGoogleCredential()


@pytest.fixture
def session_factory():
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})

    # Make SQLite behave like PostgreSQL for the tests: real SAVEPOINT/rollback semantics (documented SQLAlchemy
    # recipe for pysqlite) and enforced foreign keys.
    @event.listens_for(engine, "connect")
    def _sqlite_connect(dbapi_connection, _record):
        dbapi_connection.isolation_level = None
        dbapi_connection.execute("PRAGMA foreign_keys=ON")

    @event.listens_for(engine, "begin")
    def _sqlite_begin(connection):
        connection.exec_driver_sql("BEGIN")

    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    with factory() as db:
        for code, name, native, flag, sentence, is_iface, is_learn, order in _load_language_seed():
            db.add(
                Language(
                    code=code, name=name, native_name=native, flag=flag, interface_sentence=sentence,
                    is_interface_language=is_iface, is_learning_language=is_learn, sort_order=order,
                )
            )
        db.flush()
        m11 = _load_new_languages()
        for code, (locale, direction) in m11.EXISTING_LOCALES.items():
            row = db.get(Language, code)
            row.locale, row.text_direction = locale, direction
        for code, name, native, flag, locale, direction, order in m11.NEW_LANGUAGES:
            db.add(Language(code=code, name=name, native_name=native, flag=flag, locale=locale, text_direction=direction, sort_order=order))
        db.commit()
    yield factory
    engine.dispose()


@pytest.fixture
def verifier():
    return FakeGoogleVerifier()


@pytest.fixture
def client(session_factory, verifier):
    app = create_app()

    def _get_db():
        db = session_factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _get_db
    app.dependency_overrides[get_google_verifier] = lambda: verifier
    with TestClient(app) as test_client:
        yield test_client
