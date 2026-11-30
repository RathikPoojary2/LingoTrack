"""Admin overview and analytics: every figure is aggregated from stored rows. MOCKED: SQLite and a fake Google verifier.

Time-based aggregates are checked at the service level with a fixed 'now' (2026-03-15 12:00 UTC) and rows inserted at
chosen timestamps; the HTTP layer is checked for shape, validation and permissions.
"""
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import func, select, text

from app.models.course import Course, Unit
from app.models.progress import ChallengeAttempt, QuestionAnswer, UnitProgress
from app.models.question import Question
from app.models.user import User
from app.services import admin_analytics
from tests.admin_fixtures import as_admin, as_learner, user_id
from tests.content_fixtures import client, login, onboard, seeded, session_factory, verifier  # noqa: F401
from tests.progress_helpers import questions_of, unit_id_of
from tests.test_progress_security import pass_unit, start
from tests.test_revision import answer

NOW = datetime(2026, 3, 15, 12, 0, tzinfo=timezone.utc)
DAY = timedelta(days=1)


def at(day, hour=10):
    return datetime(2026, 3, day, hour, 0, tzinfo=timezone.utc)


@pytest.fixture
def world(client, seeded):
    """Alice and Bob exist and are onboarded (Spanish learner and German learner); returns ids and a few questions."""
    onboard(client, "alice-token", learning="es", unlock_all=False)
    onboard(client, "bob-token", learning="de", unlock_all=False)
    ids = {"alice": uuid.UUID(user_id(seeded, "google-sub-alice")), "bob": uuid.UUID(user_id(seeded, "google-sub-bob"))}
    with seeded() as db:
        db.get(User, ids["alice"]).created_at = at(10)
        db.get(User, ids["bob"]).created_at = at(14, 9)
        db.commit()
    return ids


def add_answer(seeded, user, question, when, *, ok=True, practice=True, attempt=None):
    with seeded() as db:
        last = db.scalar(select(func.max(QuestionAnswer.attempt_number)).where(QuestionAnswer.user_id == user, QuestionAnswer.question_id == question.id))
        db.add(QuestionAnswer(user_id=user, question_id=question.id, submission_id=uuid.uuid4() if practice else None, challenge_attempt_id=attempt,
                              attempt_number=(last or 0) + 1, answer={"option_id": "x"}, is_correct=ok, xp_awarded=0, request_hash="h", created_at=when))
        db.commit()


def run(seeded, days=7):
    with seeded() as db:
        return admin_analytics.analytics(db, days, now=NOW)


def test_empty_platform_has_zero_filled_series(client, seeded):
    with seeded() as db:
        out = admin_analytics.analytics(db, 5, now=NOW)
    assert [d.date.isoformat() for d in out.new_users] == ["2026-03-11", "2026-03-12", "2026-03-13", "2026-03-14", "2026-03-15"]
    assert all(d.count == 0 for d in out.new_users + out.active_users) and out.popular_learning_languages == []
    assert out.practice.answers_total == 0 and out.practice.accuracy_percent == 0 and out.hardest_questions == [] and out.exercise_performance == []
    assert (out.active_summary.daily, out.active_summary.weekly, out.active_summary.monthly) == (0, 0, 0)
    assert all(u.started == 0 and u.completion_rate_percent == 0 for u in out.unit_completion) and len(out.unit_completion) == 3


def test_new_users_and_active_users_by_day(world, seeded):
    p1, p2 = questions_of(seeded, "greetings", challenge=False)[:2]
    add_answer(seeded, world["bob"], p1, at(14, 10))
    add_answer(seeded, world["bob"], p2, at(15, 8), ok=False)
    add_answer(seeded, world["alice"], p1, at(15, 9))
    add_answer(seeded, world["alice"], p2, at(15, 11))  # two answers by one user on one day count once
    out = run(seeded)
    new = {d.date.isoformat(): d.count for d in out.new_users}
    assert len(out.new_users) == 7 and new["2026-03-10"] == 1 and new["2026-03-14"] == 1 and sum(new.values()) == 2
    active = {d.date.isoformat(): d.count for d in out.active_users}
    assert active["2026-03-14"] == 1 and active["2026-03-15"] == 2 and sum(active.values()) == 3
    assert (out.active_summary.daily, out.active_summary.weekly, out.active_summary.monthly) == (2, 2, 2)


def test_active_summary_windows(world, seeded):
    p1 = questions_of(seeded, "greetings", challenge=False)[0]
    add_answer(seeded, world["bob"], p1, NOW - timedelta(days=7))      # outside the 7-day window (today and the 6 days before)
    add_answer(seeded, world["alice"], p1, NOW - timedelta(days=20))   # inside 30 days only
    out = run(seeded, days=1)
    assert (out.active_summary.daily, out.active_summary.weekly, out.active_summary.monthly) == (0, 0, 2) and len(out.active_users) == 1
    add_answer(seeded, world["alice"], p1, NOW - timedelta(days=45))   # outside everything
    assert run(seeded).active_summary.monthly == 2


def test_attempts_count_as_activity_even_without_answers(world, seeded):
    with seeded() as db:
        db.add(ChallengeAttempt(user_id=world["bob"], unit_id=uuid.UUID(unit_id_of(seeded, "greetings")), attempt_id=uuid.uuid4(), attempt_number=1,
                                correct_count=1, total_count=5, passed=False, pass_threshold_percent=70, xp_awarded=0, request_hash="h", submitted_at=at(15, 7)))
        db.commit()
    out = run(seeded)
    assert {d.date.isoformat(): d.count for d in out.active_users}["2026-03-15"] == 1 and out.active_summary.daily == 1


def test_popular_learning_languages(world, seeded):
    out = run(seeded)
    assert [(l.language_code, l.name, l.learners) for l in out.popular_learning_languages] == [("de", "German", 1), ("es", "Spanish", 1)]


def test_unit_and_course_completion(world, seeded):
    greetings, intro = (uuid.UUID(unit_id_of(seeded, s)) for s in ("greetings", "introductions"))
    with seeded() as db:
        for unit, passed in ((greetings, True), (intro, False)):
            db.add(UnitProgress(user_id=world["bob"], unit_id=unit, started_at=at(12), completed_at=at(13) if passed else None, passed_at=at(13) if passed else None))
        db.add(UnitProgress(user_id=world["alice"], unit_id=greetings, started_at=at(12)))  # started, not passed
        db.commit()
    out = run(seeded)
    units = {u.title: u for u in out.unit_completion}
    assert (units["Greetings"].started, units["Greetings"].passed, units["Greetings"].completion_rate_percent) == (2, 1, 50)
    assert (units["Introductions"].started, units["Introductions"].passed, units["Introductions"].completion_rate_percent) == (1, 0, 0)
    assert units["People and Family"].started == 0 and units["People and Family"].completion_rate_percent == 0
    course = out.course_completion[0]
    assert (course.learners_started, course.learners_completed, course.completion_rate_percent) == (2, 0, 0)
    other_units = [uuid.UUID(unit_id_of(seeded, slug)) for slug in ("introductions", "people-and-family")]
    with seeded() as db:  # Bob passes the other two units: he has now completed the course
        for unit in other_units:
            row = db.get(UnitProgress, (world["bob"], unit)) or UnitProgress(user_id=world["bob"], unit_id=unit, started_at=at(13))
            row.completed_at = row.passed_at = at(14)
            db.add(row)
        db.commit()
    course = run(seeded).course_completion[0]
    assert (course.learners_started, course.learners_completed, course.completion_rate_percent) == (2, 1, 50)


def test_practice_stats_exclude_challenge_answers_and_old_rows(world, seeded):
    p1, p2 = questions_of(seeded, "greetings", challenge=False)[:2]
    add_answer(seeded, world["bob"], p1, at(14))
    add_answer(seeded, world["bob"], p2, at(15), ok=False)
    add_answer(seeded, world["alice"], p1, at(15))
    add_answer(seeded, world["alice"], p1, NOW - timedelta(days=40))  # outside the window
    challenge_question = questions_of(seeded, "greetings", challenge=True)[0]
    attempt_id = uuid.uuid4()
    with seeded() as db:  # a challenge answer (no submission id, belongs to an attempt): not a practice answer
        db.add(ChallengeAttempt(id=attempt_id, user_id=world["bob"], unit_id=uuid.UUID(unit_id_of(seeded, "greetings")), attempt_id=uuid.uuid4(),
                                attempt_number=1, correct_count=1, total_count=5, passed=False, pass_threshold_percent=70, xp_awarded=0,
                                request_hash="h", submitted_at=at(15, 6)))
        db.commit()
    add_answer(seeded, world["bob"], challenge_question, at(15, 6), ok=True, practice=False, attempt=attempt_id)
    out = run(seeded)
    assert (out.practice.answers_total, out.practice.correct_answers, out.practice.accuracy_percent, out.practice.learners) == (3, 2, 67, 2)
    performance = {t.type: t.answers for t in out.exercise_performance}
    assert performance == {"multiple_choice": 3, "sentence_ordering": 1}  # exercise performance DOES include the challenge answer
    per_day = {d.date.isoformat(): d.count for d in out.practice.answers_per_day}
    assert per_day["2026-03-14"] == 1 and per_day["2026-03-15"] == 2 and len(out.practice.answers_per_day) == 7


def test_exercise_performance_and_hardest_questions(world, seeded):
    qs = questions_of(seeded, "greetings", challenge=False)  # mc, mc, matching, drag_drop
    for n in range(5):
        add_answer(seeded, world["bob"], qs[0], at(15, 1 + n), ok=(n < 4))   # 4 of 5 correct
        add_answer(seeded, world["alice"], qs[1], at(15, 1 + n), ok=(n < 1))  # 1 of 5 correct
    add_answer(seeded, world["bob"], qs[2], at(15, 9), ok=True)               # matching: only 1 answer
    out = run(seeded)
    perf = {t.type: t for t in out.exercise_performance}
    assert (perf["multiple_choice"].answers, perf["multiple_choice"].correct, perf["multiple_choice"].accuracy_percent) == (10, 5, 50)
    assert (perf["matching"].answers, perf["matching"].accuracy_percent) == (1, 100)
    assert [(h.question_id, h.answers, h.accuracy_percent) for h in out.hardest_questions] == [(qs[1].id, 5, 20), (qs[0].id, 5, 80)]  # hardest first, matching (1 answer) excluded
    assert out.hardest_questions[0].prompt == qs[1].prompt


def test_data_outside_the_window_never_leaks_in(world, seeded):
    p1 = questions_of(seeded, "greetings", challenge=False)[0]
    add_answer(seeded, world["bob"], p1, NOW - timedelta(days=30))
    out = run(seeded, days=7)
    assert out.practice.answers_total == 0 and sum(d.count for d in out.active_users) == 0 and out.exercise_performance == []
    assert run(seeded, days=60).practice.answers_total == 1


# --- HTTP layer ----------------------------------------------------------------------------------------------------------------

def test_overview_equals_the_database(client, seeded):
    onboard(client, "bob-token", unlock_all=False)
    start(client, seeded, "greetings")
    answer(client, questions_of(seeded, "greetings", challenge=False)[0], True)
    as_admin(client, seeded)
    body = client.get("/admin/overview").json()
    with seeded() as db:
        scalar = lambda q: db.scalar(text(q))
        expected = dict(
            users_total=scalar("select count(*) from users"), learners=scalar("select count(*) from users where role='learner'"),
            admins=scalar("select count(*) from users where role='admin'"), disabled_users=scalar("select count(*) from users where status='disabled'"),
            languages_active=scalar("select count(*) from languages where is_active"), courses_total=scalar("select count(*) from courses"),
            courses_published=scalar("select count(*) from courses where is_published"), units_total=scalar("select count(*) from units"),
            units_published=scalar("select count(*) from units where is_published"), vocabulary_total=scalar("select count(*) from vocabulary"),
            questions_total=scalar("select count(*) from questions"), questions_published=scalar("select count(*) from questions where is_published"),
        )
    assert {k: v for k, v in body.items() if k != "active_users_30d"} == expected
    assert body["active_users_30d"] == 1 and expected["questions_published"] == 42 and expected["vocabulary_total"] == 25


def test_analytics_endpoint_shape_validation_and_live_data(client, seeded):
    onboard(client, "bob-token", unlock_all=False)
    start(client, seeded, "greetings")
    answer(client, questions_of(seeded, "greetings", challenge=False)[0], True)
    as_admin(client, seeded)
    body = client.get("/admin/analytics").json()
    assert set(body) == {"days", "from_date", "to_date", "new_users", "active_users", "active_summary", "popular_learning_languages", "unit_completion",
                         "course_completion", "practice", "exercise_performance", "hardest_questions"}
    assert body["days"] == 30 and len(body["new_users"]) == 30 and body["practice"]["answers_total"] == 1 and body["active_summary"]["daily"] == 1
    assert len(client.get("/admin/analytics", params={"days": 1}).json()["new_users"]) == 1
    assert len(client.get("/admin/analytics", params={"days": 365}).json()["active_users"]) == 365
    for bad in (0, 366, -1, "x"):
        assert client.get("/admin/analytics", params={"days": bad}).status_code == 422


def test_analytics_carry_no_personal_or_answer_data(client, seeded):
    onboard(client, "bob-token", unlock_all=False)
    start(client, seeded, "greetings")
    answer(client, questions_of(seeded, "greetings", challenge=False)[0], False)
    as_admin(client, seeded)
    text = client.get("/admin/analytics").text + client.get("/admin/overview").text
    for forbidden in ("bob@example.com", "Bob", "google-sub", "is_correct", "correct_position", "match_key", "explanation"):
        assert forbidden not in text
