"""Feature 06 tests: GET /dashboard, streak/XP/goal rules, and migration 0005.

MOCKED: in-memory SQLite and a fake Google verifier. The UTC date SQL used on PostgreSQL is checked separately
against a throwaway local PostgreSQL (not Neon); these tests pin the rules and the SQLite path.
Rows with chosen timestamps are inserted directly (the clock is injected), everything else goes through the API.
"""
import io
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from alembic import command
from sqlalchemy import func, select

import app.services.dashboard as dashboard_module
from app.models.course import Course, Section, Unit
from app.models.learning_settings import UserLearningSettings
from app.models.progress import ChallengeAttempt, QuestionAnswer, UnitProgress
from app.services.dashboard import streak_lengths
from tests.content_fixtures import client, login, onboard, seeded, session_factory, verifier  # noqa: F401
from tests.progress_helpers import correct_answer, new_id, questions_of, unit_id_of, wrong_answer
from tests.test_progress_core import _config  # offline alembic config
from tests.test_progress_security import challenge, find_leaks, pass_unit, start, user_id_of

NOW = datetime(2026, 3, 15, 12, 0, tzinfo=timezone.utc)
TODAY = NOW.date()
DAY = timedelta(days=1)


@pytest.fixture
def learner(client, seeded):
    onboard(client, unlock_all=False)
    return client


@pytest.fixture
def clock(monkeypatch):
    """Freeze 'now' to a fixed UTC moment (2026-03-15 12:00)."""
    monkeypatch.setattr(dashboard_module, "utc_now", lambda: NOW)
    return NOW


def dash(client):
    response = client.get("/dashboard")
    assert response.status_code == 200, response.text
    return response.json()


def me_id(factory, sub="google-sub-alice"):
    return user_id_of(factory, sub)


def add_practice(factory, uid, question, when, *, correct=True, xp=0):
    with factory() as db:
        last = db.scalar(select(func.max(QuestionAnswer.attempt_number)).where(QuestionAnswer.user_id == uid, QuestionAnswer.question_id == question.id))
        db.add(QuestionAnswer(
            user_id=uid, question_id=question.id, submission_id=uuid.uuid4(), attempt_number=(last or 0) + 1,
            answer={"option_id": "x"}, is_correct=correct, xp_awarded=xp, request_hash="h", created_at=when,
        ))
        db.commit()


def add_attempt(factory, uid, unit_id, when, *, passed=False, xp=0):
    with factory() as db:
        last = db.scalar(select(func.max(ChallengeAttempt.attempt_number)).where(ChallengeAttempt.user_id == uid, ChallengeAttempt.unit_id == unit_id))
        db.add(ChallengeAttempt(
            user_id=uid, unit_id=unit_id, attempt_id=uuid.uuid4(), attempt_number=(last or 0) + 1,
            correct_count=5 if passed else 1, total_count=5, passed=passed, pass_threshold_percent=70,
            xp_awarded=xp, request_hash="h", submitted_at=when,
        ))
        db.commit()


def practice_questions(factory, slug="greetings"):
    return questions_of(factory, slug, challenge=False)


def set_goal(factory, uid, value):
    with factory() as db:
        db.get(UserLearningSettings, uid).daily_goal_xp = value
        db.commit()


# --- access and shape ---------------------------------------------------------------------------------------

def test_dashboard_requires_sign_in_and_onboarding(client, seeded):
    assert client.get("/dashboard").status_code == 401
    login(client)  # signed in, not onboarded
    response = client.get("/dashboard")
    assert response.status_code == 403 and response.json()["detail"] == "Onboarding required"


def test_new_learner_dashboard_is_all_real_zeros_with_the_first_unit_as_current(learner, seeded, clock):
    body = dash(learner)
    assert set(body) == {"as_of_date", "welcome", "stats", "continue_learning", "path_preview", "revision", "achievements"}
    assert body["revision"] == {"due_count": 0, "needs_review_count": 0}  # nothing started, so no words encountered
    assert body["as_of_date"] == "2026-03-15"
    assert body["welcome"]["name"] == "Alice" and body["welcome"]["level"] == "A1"
    assert body["welcome"]["interface_language"]["code"] == "en" and body["welcome"]["learning_language"]["code"] == "de"
    assert body["stats"] == {
        "xp_total": 0,
        "streak": {"current": 0, "longest": 0, "active_today": False, "last_active_date": None},
        "daily_goal": {"target_xp": 20, "earned_today_xp": 0, "met": False},
        "course_progress": {"units_completed": 0, "units_total": 3, "percent": 0},
    }
    assert body["continue_learning"]["unit_title"] == "Greetings"
    assert body["continue_learning"]["status"] == "available"
    assert [(i["status"], i["is_locked"]) for i in body["path_preview"]] == [("available", False), ("locked", True), ("locked", True)]


def test_dashboard_never_writes(learner, seeded):
    def counts():
        with seeded() as db:
            return [db.scalar(select(func.count()).select_from(m)) for m in (UnitProgress, QuestionAnswer, ChallengeAttempt, UserLearningSettings)]

    before = counts()
    for _ in range(3):
        dash(learner)
    assert counts() == before


# --- XP: total vs today, and activity vs XP -------------------------------------------------------------------------

def test_practice_and_challenge_xp_flow_through_the_real_api(learner, seeded):
    start(learner, seeded, "greetings")
    q1, q2 = practice_questions(seeded)[:2]
    assert learner.post(f"/questions/{q1.id}/answer", json={"submission_id": new_id(), "answer": wrong_answer(q1)}).json()["xp_awarded"] == 0
    stats = dash(learner)["stats"]
    assert (stats["xp_total"], stats["streak"]["active_today"], stats["streak"]["current"]) == (0, False, 0)  # a wrong answer is neither XP nor activity

    sub = new_id()
    body = {"submission_id": sub, "answer": correct_answer(q1)}
    assert learner.post(f"/questions/{q1.id}/answer", json=body).json()["xp_awarded"] == 10
    stats = dash(learner)["stats"]
    assert (stats["xp_total"], stats["daily_goal"]["earned_today_xp"], stats["streak"]["current"], stats["streak"]["active_today"]) == (10, 10, 1, True)
    assert stats["daily_goal"]["met"] is False

    learner.post(f"/questions/{q1.id}/answer", json=body)  # replay: no duplicate XP
    assert dash(learner)["stats"]["xp_total"] == 10

    assert learner.post(f"/questions/{q2.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(q2)}).json()["xp_awarded"] == 10
    stats = dash(learner)["stats"]
    assert (stats["xp_total"], stats["daily_goal"]["earned_today_xp"], stats["daily_goal"]["met"]) == (20, 20, True)  # exactly the target

    result = challenge(learner, seeded, "greetings")
    assert result.json()["xp_awarded"] == 50
    stats = dash(learner)["stats"]
    assert stats["xp_total"] == 70 and stats["daily_goal"]["earned_today_xp"] == 70
    assert stats["course_progress"]["units_completed"] == 1


def test_repeat_correct_answer_is_activity_but_earns_no_xp(learner, seeded, clock):
    uid, q = me_id(seeded), practice_questions(seeded)[0]
    add_practice(seeded, uid, q, NOW - 2 * DAY, correct=True, xp=10)  # the only XP, two days ago
    add_practice(seeded, uid, q, NOW - timedelta(hours=1), correct=True, xp=0)  # repeat today
    stats = dash(learner)["stats"]
    assert stats["streak"]["active_today"] is True and stats["streak"]["current"] == 1
    assert stats["daily_goal"]["earned_today_xp"] == 0 and stats["xp_total"] == 10


def test_failed_challenge_is_activity_with_no_xp(learner, seeded, clock):
    uid = me_id(seeded)
    add_attempt(seeded, uid, uuid.UUID(unit_id_of(seeded, "greetings")), NOW - timedelta(hours=2), passed=False)
    stats = dash(learner)["stats"]
    assert stats["streak"]["active_today"] is True and stats["streak"]["current"] == 1
    assert stats["daily_goal"]["earned_today_xp"] == 0 and stats["xp_total"] == 0


def test_wrong_practice_answer_is_neither_activity_nor_xp(learner, seeded, clock):
    add_practice(seeded, me_id(seeded), practice_questions(seeded)[0], NOW - timedelta(hours=1), correct=False)
    stats = dash(learner)["stats"]
    assert stats["streak"]["active_today"] is False and stats["streak"]["current"] == 0 and stats["streak"]["last_active_date"] is None


def test_challenge_answer_rows_do_not_count_as_practice_activity(learner, seeded, clock):
    """A correct answer stored inside a challenge attempt is covered by the attempt itself, not counted twice or on its own."""
    uid, q = me_id(seeded), practice_questions(seeded)[0]
    unit = uuid.UUID(unit_id_of(seeded, "greetings"))
    add_attempt(seeded, uid, unit, NOW - 3 * DAY, passed=False)
    with seeded() as db:
        attempt = db.scalar(select(ChallengeAttempt))
        db.add(QuestionAnswer(user_id=uid, question_id=q.id, challenge_attempt_id=attempt.id, attempt_number=1, answer={}, is_correct=True,
                              xp_awarded=0, request_hash="h", created_at=NOW))  # same user, "today", but part of the older attempt
        db.commit()
    assert dash(learner)["stats"]["streak"]["active_today"] is False


def test_xp_today_excludes_yesterday_and_total_includes_everything(learner, seeded, clock):
    uid = me_id(seeded)
    q1, q2, q3 = practice_questions(seeded)[:3]
    add_practice(seeded, uid, q1, NOW - DAY, xp=10)
    add_practice(seeded, uid, q2, NOW - timedelta(hours=3), xp=10)
    add_attempt(seeded, uid, uuid.UUID(unit_id_of(seeded, "greetings")), NOW - 5 * DAY, passed=True, xp=50)
    stats = dash(learner)["stats"]
    assert stats["xp_total"] == 70 and stats["daily_goal"]["earned_today_xp"] == 10


def test_goal_target_comes_from_the_stored_setting_and_met_flips_at_the_target(learner, seeded, clock):
    uid, q = me_id(seeded), practice_questions(seeded)[0]
    add_practice(seeded, uid, q, NOW - timedelta(hours=1), xp=10)
    assert dash(learner)["stats"]["daily_goal"] == {"target_xp": 20, "earned_today_xp": 10, "met": False}
    set_goal(seeded, uid, 10)
    assert dash(learner)["stats"]["daily_goal"] == {"target_xp": 10, "earned_today_xp": 10, "met": True}
    set_goal(seeded, uid, 11)
    assert dash(learner)["stats"]["daily_goal"]["met"] is False


def test_daily_goal_has_a_database_range(learner, seeded):
    uid = me_id(seeded)
    from sqlalchemy.exc import IntegrityError
    for bad in (9, 501, 0, -5):
        with seeded() as db, pytest.raises(IntegrityError):
            db.get(UserLearningSettings, uid).daily_goal_xp = bad
            db.commit()
    for good in (10, 500):
        set_goal(seeded, uid, good)


# --- streak ------------------------------------------------------------------------------------------------------

def test_streak_lengths_pure_rules():
    d = lambda n: TODAY - timedelta(days=n)
    assert streak_lengths(set(), TODAY) == (0, 0, None)
    assert streak_lengths({d(0)}, TODAY) == (1, 1, d(0))
    assert streak_lengths({d(0), d(1), d(2)}, TODAY) == (3, 3, d(0))
    assert streak_lengths({d(1), d(2)}, TODAY) == (2, 2, d(1))  # nothing yet today: yesterday keeps it alive
    assert streak_lengths({d(2), d(3)}, TODAY) == (0, 2, d(2))  # missed yesterday: broken
    assert streak_lengths({d(0), d(2), d(3), d(4)}, TODAY) == (1, 3, d(0))  # gap resets; longest survives
    assert streak_lengths({d(10), d(9), d(8), d(7), d(0)}, TODAY) == (1, 4, d(0))


@pytest.mark.parametrize("offsets, expected", [
    ([0, 1, 2], (3, 3)),
    ([1, 2], (2, 2)),
    ([2, 3], (0, 2)),
    ([0, 2, 3, 4], (1, 3)),
])
def test_streak_through_the_api(learner, seeded, clock, offsets, expected):
    uid, q = me_id(seeded), practice_questions(seeded)[0]
    for n in offsets:
        add_practice(seeded, uid, q, NOW - n * DAY)
    streak = dash(learner)["stats"]["streak"]
    assert (streak["current"], streak["longest"]) == expected


def test_streak_mixes_practice_days_and_challenge_days(learner, seeded, clock):
    uid, q = me_id(seeded), practice_questions(seeded)[0]
    add_practice(seeded, uid, q, NOW)
    add_attempt(seeded, uid, uuid.UUID(unit_id_of(seeded, "greetings")), NOW - DAY, passed=False)
    add_practice(seeded, uid, q, NOW - 2 * DAY)
    assert dash(learner)["stats"]["streak"]["current"] == 3


def test_day_boundary_is_utc_midnight(learner, seeded, monkeypatch):
    uid, q = me_id(seeded), practice_questions(seeded)[0]
    add_practice(seeded, uid, q, datetime(2026, 3, 14, 23, 59, 59, tzinfo=timezone.utc), xp=10)  # still the 14th
    add_practice(seeded, uid, q, datetime(2026, 3, 15, 0, 0, 0, tzinfo=timezone.utc), xp=0)  # the 15th
    monkeypatch.setattr(dashboard_module, "utc_now", lambda: datetime(2026, 3, 15, 0, 0, 1, tzinfo=timezone.utc))
    stats = dash(learner)["stats"]
    assert stats["streak"] == {"current": 2, "longest": 2, "active_today": True, "last_active_date": "2026-03-15"}
    assert stats["daily_goal"]["earned_today_xp"] == 0  # the 10 XP belongs to the 14th
    monkeypatch.setattr(dashboard_module, "utc_now", lambda: datetime(2026, 3, 14, 23, 59, 59, tzinfo=timezone.utc))
    stats = dash(learner)["stats"]
    assert stats["daily_goal"]["earned_today_xp"] == 10 and stats["streak"]["active_today"] is True


def test_a_non_utc_clock_is_converted_to_utc(learner, seeded, monkeypatch):
    from datetime import timezone as tz
    plus_two = tz(timedelta(hours=2))
    monkeypatch.setattr(dashboard_module, "utc_now", lambda: datetime(2026, 3, 16, 1, 30, tzinfo=plus_two))  # 2026-03-15 23:30 UTC
    assert dash(learner)["as_of_date"] == "2026-03-15"


# --- course progress, continue learning, preview ------------------------------------------------------------------------

def add_course(factory, slug, level, unit_slugs, *, language="de", published=True):
    with factory() as db:
        course = Course(slug=slug, language_code=language, level=level, title=slug, is_published=published)
        section = Section(slug=f"{slug}-s", title=f"{slug} section", sort_order=1, is_published=True)
        for i, unit_slug in enumerate(unit_slugs, 1):
            section.units.append(Unit(slug=unit_slug, title=unit_slug, sort_order=i, is_published=True))
        course.sections.append(section)
        db.add(course)
        db.commit()


def test_course_progress_matches_get_progress(learner, seeded):
    pass_unit(learner, seeded, "greetings")
    course = learner.get("/progress").json()["courses"][0]
    summary = dash(learner)["stats"]["course_progress"]
    assert summary == {"units_completed": course["units_completed"], "units_total": course["units_total"], "percent": course["percent_complete"]}
    assert summary == {"units_completed": 1, "units_total": 3, "percent": 33}


def test_unpublished_and_other_language_content_is_ignored(learner, seeded):
    add_course(seeded, "es-a1", "A1", ["es-1", "es-2"], language="es")
    add_course(seeded, "de-hidden", "A2", ["h-1"], published=False)
    with seeded() as db:
        db.scalar(select(Unit).where(Unit.slug == "people-and-family")).is_published = False
        db.commit()
    body = dash(learner)
    assert body["stats"]["course_progress"]["units_total"] == 2
    assert [i["title"] for i in body["path_preview"]] == ["Greetings", "Introductions"]


def test_continue_learning_follows_the_path_and_reports_section_progress(learner, seeded):
    assert dash(learner)["continue_learning"]["section_units_total"] == 3
    pass_unit(learner, seeded, "greetings")
    body = dash(learner)
    current = body["continue_learning"]
    assert (current["unit_title"], current["status"]) == ("Introductions", "available")
    assert (current["section_units_completed"], current["section_percent"]) == (1, 33)
    assert [(i["title"], i["status"]) for i in body["path_preview"]] == [("Introductions", "available"), ("People and Family", "locked")]
    start(learner, seeded, "introductions")
    assert dash(learner)["continue_learning"]["status"] == "in_progress"


def test_preview_is_capped_at_five_starts_at_the_current_unit_and_keeps_lock_state(learner, seeded):
    add_course(seeded, "de-a2", "A2", ["a2-1", "a2-2", "a2-3"])
    pass_unit(learner, seeded, "greetings")
    preview = dash(learner)["path_preview"]
    assert [i["title"] for i in preview] == ["Introductions", "People and Family", "a2-1", "a2-2", "a2-3"]
    assert [i["status"] for i in preview] == ["available", "locked", "locked", "locked", "locked"]
    assert all(i["is_locked"] == (i["status"] == "locked") for i in preview)
    add_course(seeded, "de-b1", "B1", ["b1-1", "b1-2"])
    assert len(dash(learner)["path_preview"]) == 5


def test_nothing_current_when_every_unit_is_completed_or_nothing_is_published(client, seeded):
    onboard(client, unlock_all=True)
    body = dash(client)
    assert body["continue_learning"] is None and body["path_preview"] == []
    assert body["stats"]["course_progress"] == {"units_completed": 3, "units_total": 3, "percent": 100}
    with seeded() as db:
        db.scalar(select(Course)).is_published = False
        db.commit()
    body = dash(client)
    assert body["continue_learning"] is None and body["stats"]["course_progress"] == {"units_completed": 0, "units_total": 0, "percent": 0}


def test_completed_units_after_the_current_one_keep_their_status_in_the_preview(learner, seeded):
    unit = lambda s: uuid.UUID(unit_id_of(seeded, s))
    uid = me_id(seeded)
    with seeded() as db:  # an admin-style gap: units 1 unmet, unit 2 already passed earlier
        moment = datetime.now(timezone.utc)
        db.add(UnitProgress(user_id=uid, unit_id=unit("introductions"), started_at=moment, completed_at=moment, passed_at=moment))
        db.commit()
    preview = dash(learner)["path_preview"]
    assert [(i["title"], i["status"]) for i in preview] == [("Greetings", "available"), ("Introductions", "completed"), ("People and Family", "available")]


# --- isolation and leaks ---------------------------------------------------------------------------------------------

def test_one_learner_never_sees_anothers_numbers(client, seeded, clock):
    onboard(client, "alice-token", unlock_all=False)
    q = practice_questions(seeded)[0]
    alice = me_id(seeded)
    add_practice(seeded, alice, q, NOW, xp=10)
    add_attempt(seeded, alice, uuid.UUID(unit_id_of(seeded, "greetings")), NOW - DAY, passed=True, xp=50)
    assert dash(client)["stats"]["xp_total"] == 60
    onboard(client, "bob-token", unlock_all=False)
    bob = dash(client)
    assert bob["welcome"]["name"] == "Bob"
    assert bob["stats"]["xp_total"] == 0 and bob["stats"]["streak"]["current"] == 0 and bob["stats"]["course_progress"]["units_completed"] == 0


def test_dashboard_response_has_only_documented_keys_and_no_answer_data(learner, seeded):
    start(learner, seeded, "greetings")
    qs = questions_of(seeded, "greetings", challenge=True) + practice_questions(seeded)
    response = learner.get("/dashboard")
    body = response.json()
    assert find_leaks(body) == []
    text = response.text
    for q in qs:
        assert str(q.id) not in text
        assert q.explanation not in text
        for option in q.options:
            assert str(option.id) not in text
    for secret in ("alice@example.com", "google-sub-alice", "jwt", "token", "request_hash"):
        assert secret not in text
    assert set(body["welcome"]) == {"name", "picture_url", "interface_language", "learning_language", "level"}
    assert set(body["stats"]) == {"xp_total", "streak", "daily_goal", "course_progress"}
    assert set(body["continue_learning"]) == {"unit_id", "unit_title", "section_title", "status", "section_units_completed", "section_units_total", "section_percent"}


# --- migration 0005 (offline SQL; never touches a database) ---------------------------------------------------------------

def test_0005_sql_is_additive():
    buffer = io.StringIO()
    command.upgrade(_config(buffer), "0004:0005", sql=True)
    statements = [line.strip() for line in buffer.getvalue().splitlines() if line.strip() and not line.strip().startswith("--")]
    assert "ALTER TABLE user_learning_settings ADD COLUMN daily_goal_xp INTEGER DEFAULT 20 NOT NULL;" in statements
    assert any("ck_user_learning_settings_daily_goal_xp_valid CHECK (daily_goal_xp BETWEEN 10 AND 500)" in s for s in statements)
    assert not [s for s in statements if s.startswith(("DROP", "DELETE", "TRUNCATE", "INSERT", "CREATE TABLE"))]
    assert len([s for s in statements if s.startswith("ALTER TABLE")]) == 2


def test_0005_downgrade_only_removes_its_own_column_and_constraint():
    buffer = io.StringIO()
    command.downgrade(_config(buffer), "0005:0004", sql=True)
    sql = buffer.getvalue()
    assert "DROP COLUMN daily_goal_xp" in sql and "DROP CONSTRAINT ck_user_learning_settings_daily_goal_xp_valid" in sql
    assert "DROP TABLE" not in sql


def test_model_and_migration_agree_on_the_daily_goal_column():
    from app.db.base import Base
    table = Base.metadata.tables["user_learning_settings"]
    column = table.c.daily_goal_xp
    assert not column.nullable and str(column.server_default.arg) == "20"
    assert any(c.name == "ck_user_learning_settings_daily_goal_xp_valid" for c in table.constraints)


def test_the_postgresql_day_expression_is_groupable():
    """SQLite cannot catch this: PostgreSQL rejects GROUP BY <expr> unless it is textually identical to the SELECT expression,
    so the UTC zone must be a literal and not a per-use bind parameter (found by the real-PostgreSQL run)."""
    from types import SimpleNamespace

    from sqlalchemy import select
    from sqlalchemy.dialects import postgresql

    from app.models.user import User

    db = SimpleNamespace(get_bind=lambda: SimpleNamespace(dialect=SimpleNamespace(name="postgresql")))
    day = dashboard_module._day_expression(db, User.created_at)
    sql = str(select(day, func.count()).group_by(day).compile(dialect=postgresql.dialect()))
    expression = "CAST(timezone('UTC', users.created_at) AS DATE)"
    select_part, group_part = sql.split("GROUP BY")
    assert expression in select_part and group_part.strip() == expression  # identical text on both sides
    assert "%(" not in sql  # no per-use bind parameter for the zone
