"""Unlock ordering across courses/sections and idempotent replay races (pre-migration review, Feature 05).

MOCKED: in-memory SQLite and a fake Google verifier. The real-thread concurrency behaviour was checked
separately against a local scratch PostgreSQL (not Neon); these tests only pin the deterministic parts.
"""
import pytest
from sqlalchemy import select

import app.services.submissions as submissions_module
from app.models.course import Course, Section, Unit
from app.models.progress import ChallengeAttempt, QuestionAnswer
from tests.content_fixtures import client, onboard, seeded, session_factory, verifier  # noqa: F401
from tests.progress_helpers import challenge_body, correct_answer, new_id, questions_of, unit_id_of


@pytest.fixture
def learner(client, seeded):
    onboard(client, unlock_all=False)
    return client


def add_course(factory, slug, level, unit_slug, *, language="de", published=True):
    """A published course with one section and one question-less unit."""
    with factory() as db:
        course = Course(slug=slug, language_code=language, level=level, title=slug, is_published=published)
        section = Section(slug=f"{slug}-s", title=f"{slug} section", sort_order=1, is_published=True)
        section.units.append(Unit(slug=unit_slug, title=unit_slug, sort_order=1, is_published=True))
        course.sections.append(section)
        db.add(course)
        db.commit()


def mutate(factory, fn):
    with factory() as db:
        fn(db)
        db.commit()


def path(client):
    """Unit slug -> status, in path order."""
    return {u["slug"]: u["status"] for c in client.get("/progress").json()["courses"] for u in c["units"]}


def pass_scored_unit(client, factory, slug):
    unit = unit_id_of(factory, slug)
    assert client.post(f"/units/{unit}/start").status_code == 200
    body = challenge_body(questions_of(factory, slug, challenge=True))
    assert client.post(f"/units/{unit}/challenge", json=body).json()["passed"] is True


def pass_unscored_unit(client, factory, slug):
    unit = unit_id_of(factory, slug)
    assert client.post(f"/units/{unit}/start").status_code == 200
    assert client.post(f"/units/{unit}/complete").status_code == 200


# --- which unit is first when several courses share a learning language ------------------------------------

def test_first_unit_is_in_the_lowest_level_course_and_later_courses_start_locked(learner, seeded):
    add_course(seeded, "de-a2", "A2", "a2-unit")
    assert path(learner) == {"greetings": "available", "introductions": "locked", "people-and-family": "locked", "a2-unit": "locked"}


def test_second_course_unlocks_only_after_the_last_unit_of_the_first(learner, seeded):
    add_course(seeded, "de-a2", "A2", "a2-unit")
    pass_scored_unit(learner, seeded, "greetings")
    pass_scored_unit(learner, seeded, "introductions")
    assert path(learner)["a2-unit"] == "locked"  # the A1 course is not finished yet
    pass_scored_unit(learner, seeded, "people-and-family")
    assert path(learner)["a2-unit"] == "available"  # crossing the course boundary follows the same rule
    assert learner.post(f"/units/{unit_id_of(seeded, 'a2-unit')}/start").status_code == 200


def test_if_the_first_course_is_unpublished_the_next_courses_first_unit_is_always_available(learner, seeded):
    add_course(seeded, "de-a2", "A2", "a2-unit")
    mutate(seeded, lambda db: setattr(db.scalar(select(Course).where(Course.slug == "de-a1")), "is_published", False))
    assert path(learner) == {"a2-unit": "available"}
    assert learner.post(f"/units/{unit_id_of(seeded, 'a2-unit')}/start").status_code == 200


def test_same_level_courses_are_ordered_by_slug_so_the_first_slug_holds_the_first_unit(learner, seeded):
    add_course(seeded, "a-first", "A1", "first-unit")
    statuses = path(learner)
    assert list(statuses) == ["first-unit", "greetings", "introductions", "people-and-family"]
    assert statuses["first-unit"] == "available" and statuses["greetings"] == "locked"


def test_first_unit_skips_an_unpublished_first_unit_and_an_unpublished_first_section(learner, seeded):
    mutate(seeded, lambda db: setattr(db.scalar(select(Unit).where(Unit.slug == "greetings")), "is_published", False))
    assert path(learner) == {"introductions": "available", "people-and-family": "locked"}
    mutate(seeded, lambda db: setattr(db.scalar(select(Section).where(Section.slug == "foundation")), "is_published", False))
    assert path(learner) == {}  # nothing published remains in the learner's language


def test_a_course_in_another_language_never_changes_the_path_and_is_not_reachable(learner, seeded):
    add_course(seeded, "es-a1", "A1", "spanish-unit", language="es")
    assert path(learner) == {"greetings": "available", "introductions": "locked", "people-and-family": "locked"}
    assert learner.post(f"/units/{unit_id_of(seeded, 'spanish-unit')}/start").status_code == 404
    assert learner.get(f"/units/{unit_id_of(seeded, 'spanish-unit')}").status_code == 404


def test_unscored_unit_in_a_second_course_unlocks_the_one_after_it(learner, seeded):
    add_course(seeded, "de-a2", "A2", "a2-unit")
    add_course(seeded, "de-b1", "B1", "b1-unit")
    for slug in ("greetings", "introductions", "people-and-family"):
        pass_scored_unit(learner, seeded, slug)
    assert path(learner)["b1-unit"] == "locked"
    pass_unscored_unit(learner, seeded, "a2-unit")
    assert path(learner)["b1-unit"] == "available"


# --- idempotent replay when the first replay check misses (what a concurrent duplicate looks like) ----------------

def _miss_first_replay_check(monkeypatch, name):
    """Make the first replay lookup behave as if the identical request had not committed yet."""
    real = getattr(submissions_module, name)
    calls = {"n": 0}

    def wrapper(*args, **kwargs):
        calls["n"] += 1
        return None if calls["n"] == 1 else real(*args, **kwargs)

    monkeypatch.setattr(submissions_module, name, wrapper)


def test_duplicate_challenge_whose_first_replay_check_missed_still_gets_the_stored_result(learner, seeded, monkeypatch):
    unit = unit_id_of(seeded, "greetings")
    learner.post(f"/units/{unit}/start")
    body = challenge_body(questions_of(seeded, "greetings", challenge=True))
    first = learner.post(f"/units/{unit}/challenge", json=body)
    assert first.status_code == 200

    _miss_first_replay_check(monkeypatch, "_challenge_replay")
    second = learner.post(f"/units/{unit}/challenge", json=body)
    assert second.status_code == 200 and second.json() == first.json()
    with seeded() as db:
        assert len(db.scalars(select(ChallengeAttempt)).all()) == 1
        assert len(db.scalars(select(QuestionAnswer)).all()) == len(body["answers"])


def test_duplicate_practice_answer_whose_first_replay_check_missed_still_gets_the_stored_result(learner, seeded, monkeypatch):
    learner.post(f"/units/{unit_id_of(seeded, 'greetings')}/start")
    question = questions_of(seeded, "greetings", challenge=False)[0]
    body = {"submission_id": new_id(), "answer": correct_answer(question)}
    first = learner.post(f"/questions/{question.id}/answer", json=body)
    assert first.json()["xp_awarded"] == 10

    _miss_first_replay_check(monkeypatch, "_practice_replay")
    second = learner.post(f"/questions/{question.id}/answer", json=body)
    assert second.status_code == 200 and second.json() == first.json()
    with seeded() as db:
        assert len(db.scalars(select(QuestionAnswer)).all()) == 1


def test_key_reused_with_a_different_payload_is_still_a_conflict_after_the_lock(learner, seeded, monkeypatch):
    unit = unit_id_of(seeded, "greetings")
    learner.post(f"/units/{unit}/start")
    questions = questions_of(seeded, "greetings", challenge=True)
    key = new_id()
    assert learner.post(f"/units/{unit}/challenge", json=challenge_body(questions, attempt_id=key)).status_code == 200
    _miss_first_replay_check(monkeypatch, "_challenge_replay")
    different = challenge_body(questions, correct_count=1, attempt_id=key)
    assert learner.post(f"/units/{unit}/challenge", json=different).status_code == 409
