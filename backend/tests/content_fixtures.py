"""Fixtures for content/progress tests (MOCKED Google, in-memory SQLite; not a real Neon database)."""
import uuid
from datetime import datetime, timezone

import pytest
from sqlalchemy import select

from app.db.session import get_db
from app.models.course import Unit
from app.models.progress import UnitProgress
from app.seed.content import seed_content
from tests.auth_fixtures import ALICE, BOB, client, session_factory, verifier  # noqa: F401


@pytest.fixture
def seeded(session_factory, monkeypatch):
    """session_factory with the ORIGINAL three-unit, English-only course loaded (most legacy tests are written against it).
    The curriculum extension (sections 2 and 3, Hindi meanings) has its own fixture, `seeded_full`."""
    import app.seed.content as seed_module

    monkeypatch.setattr(seed_module, "EXTRA_SECTIONS", ())
    monkeypatch.setattr(seed_module, "EXTRA_MEANINGS", {})
    monkeypatch.setattr(seed_module, "OTHER_COURSES", [])
    with session_factory() as db:
        seed_content(db)
        db.commit()
    return session_factory


@pytest.fixture
def seeded_full(session_factory, monkeypatch):
    """session_factory with the full GERMAN seed (10 units in 3 sections, English and Hindi meanings), no other language."""
    import app.seed.content as seed_module

    monkeypatch.setattr(seed_module, "OTHER_COURSES", [])
    with session_factory() as db:
        seed_content(db)
        db.commit()
    return session_factory


@pytest.fixture
def seeded_all(session_factory):
    """session_factory with every course (German, Spanish, French, Italian, Japanese, English)."""
    with session_factory() as db:
        seed_content(db)
        db.commit()
    return session_factory


def login(client, credential="alice-token"):
    client.cookies.clear()
    response = client.post("/auth/google", json={"credential": credential})
    assert response.status_code == 200, response.text
    return response.json()


def unlock_all_units(client):
    """Give the signed-in user a passed progress row for every unit (Feature 04 tests predate unit locking)."""
    user_id = uuid.UUID(client.get("/auth/me").json()["id"])
    generator = client.app.dependency_overrides[get_db]()
    db = next(generator)
    try:
        moment = datetime.now(timezone.utc)
        for unit_id in db.scalars(select(Unit.id)).all():
            if db.get(UnitProgress, (user_id, unit_id)) is None:
                db.add(UnitProgress(user_id=user_id, unit_id=unit_id, started_at=moment, completed_at=moment, passed_at=moment))
        db.commit()
    finally:
        generator.close()


def onboard(client, credential="alice-token", interface="en", learning="de", level="A1", unlock_all=True):
    """Sign in and complete onboarding; the client keeps the session cookie.

    unlock_all=True (default) marks every unit as completed so content tests can reach any unit;
    pass unlock_all=False to start as a brand-new learner with nothing unlocked beyond the first unit.
    """
    login(client, credential)
    response = client.post(
        "/onboarding", json={"interface_language": interface, "learning_language": learning, "level": level}
    )
    assert response.status_code == 201, response.text
    if unlock_all:
        unlock_all_units(client)
    return response.json()
