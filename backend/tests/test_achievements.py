"""Achievements (mvp section 8G): definitions, idempotent awarding, progress toward the next one, dashboard block.

MOCKED: in-memory SQLite and a fake Google verifier. Concurrency of the insert-if-absent award is checked on a
throwaway local PostgreSQL (not Neon) in addition to the primary-key test here.
"""
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

import app.services.achievements as achievements_module
from app.db.upsert import insert_ignore
from app.models.achievement import Achievement, UserAchievement
from app.models.progress import ChallengeAttempt, QuestionAnswer
from app.models.question import Question
from app.seed.achievements_data import ACHIEVEMENTS
from app.seed.content import seed_content
from app.seed.content_data import UNITS
from app.services import achievements
from tests.content_fixtures import client, login, onboard, seeded, session_factory, verifier  # noqa: F401
from tests.progress_helpers import challenge_body, correct_answer, new_id, questions_of, unit_id_of, wrong_answer
from tests.test_progress_security import challenge, find_leaks, pass_unit, start
from tests.test_revision import answer, mutate, put_answer, uid


@pytest.fixture
def learner(client, seeded):
    onboard(client, unlock_all=False)
    return client


@pytest.fixture
def started(learner, seeded):
    assert start(learner, seeded, "greetings").status_code == 200
    return learner


def listing(client):
    response = client.get("/achievements")
    assert response.status_code == 200, response.text
    return response.json()


def by_code(client):
    return {a["code"]: a for a in listing(client)["achievements"]}


def earned_rows(factory, user=None):
    with factory() as db:
        query = select(func.count()).select_from(UserAchievement)
        if user:
            query = query.where(UserAchievement.user_id == user)
        return db.scalar(query)


def practice(seeded):
    return questions_of(seeded, "greetings", challenge=False)[:4]


def extras_q(seeded):
    return questions_of(seeded, "greetings", challenge=False)[4:]


# --- seed ----------------------------------------------------------------------------------------------------

def test_definitions_are_seeded_deterministically_and_idempotently(seeded):
    with seeded() as db:
        rows = list(db.scalars(select(Achievement)))
        assert len(rows) == len(ACHIEVEMENTS) == 13
        assert {r.code for r in rows} == {a.code for a in ACHIEVEMENTS} and all(r.is_active for r in rows)
        before = {r.code: r.id for r in rows}
        summary = seed_content(db)
        db.commit()
        assert not [k for k in summary if k.endswith(".created") or k.endswith(".updated")], summary
        assert {r.code: r.id for r in db.scalars(select(Achievement))} == before


def test_the_seed_never_reactivates_what_an_admin_switched_off(seeded):
    with seeded() as db:
        db.scalar(select(Achievement).where(Achievement.code == "century")).is_active = False
        db.commit()
        seed_content(db)
        db.commit()
        assert db.scalar(select(Achievement).where(Achievement.code == "century")).is_active is False


def test_every_threshold_is_reachable_with_the_seeded_content():
    words = sum(len(u.vocabulary) for u in UNITS)
    practice_questions = sum(1 for u in UNITS for q in u.questions if q.is_published and not q.is_challenge)
    max_xp = 10 * practice_questions + 50 * len(UNITS)
    limit = {"correct_practice_answers": practice_questions, "xp_total": max_xp, "units_passed": len(UNITS), "words_encountered": words,
             "words_mastered": words, "perfect_challenges": len(UNITS), "longest_streak": 365}
    for a in ACHIEVEMENTS:
        assert a.metric in achievements.METRICS and a.threshold <= limit[a.metric], a.code
    assert len({a.code for a in ACHIEVEMENTS}) == len(ACHIEVEMENTS)


def test_database_constraints(seeded):
    with seeded() as db:
        with pytest.raises(IntegrityError):
            db.add(Achievement(code="zero", name="x", description="x", metric="xp_total", threshold=0))
            db.commit()
        db.rollback()
        with pytest.raises(IntegrityError):
            db.add(Achievement(code="century", name="dup", description="x", metric="xp_total", threshold=5))
            db.commit()


# --- endpoint ---------------------------------------------------------------------------------------------------

def test_access_rules(client, seeded):
    assert client.get("/achievements").status_code == 401
    login(client)
    response = client.get("/achievements")
    assert response.status_code == 403 and response.json()["detail"] == "Onboarding required"


def test_a_new_learner_has_nothing_earned_and_zero_progress(learner):
    body = listing(learner)
    assert body["earned_count"] == 0 and body["total_count"] == 13 and len(body["achievements"]) == 13
    assert [a["code"] for a in body["achievements"]] == [a.code for a in sorted(ACHIEVEMENTS, key=lambda a: (a.sort_order, a.code))]
    for a in body["achievements"]:
        assert set(a) == {"code", "name", "description", "icon", "earned", "earned_at", "current", "threshold", "percent"}
        assert a["earned"] is False and a["earned_at"] is None and a["current"] == 0 and a["percent"] == 0


def test_first_correct_practice_answer_earns_first_steps_but_a_wrong_one_does_not(started, seeded):
    p1 = practice(seeded)[0]
    answer(started, p1, False)
    assert by_code(started)["first-steps"]["earned"] is False and earned_rows(seeded) == 0
    answer(started, p1, True)
    first = by_code(started)["first-steps"]
    assert first["earned"] is True and first["earned_at"] and first["percent"] == 100
    assert by_code(started)["warming-up"]["current"] == 1 and by_code(started)["warming-up"]["percent"] == 10


def test_awarding_is_idempotent_and_never_moves_earned_at(started, seeded):
    p1 = practice(seeded)[0]
    answer(started, p1, True)
    first = by_code(started)["first-steps"]["earned_at"]
    for _ in range(3):
        answer(started, p1, True)
        listing(started)
    assert by_code(started)["first-steps"]["earned_at"] == first
    assert earned_rows(seeded) == 1
    with seeded() as db:
        user = db.get(__import__("app.models.user", fromlist=["User"]).User, uid(seeded))
        assert achievements.evaluate(db, user) == []  # nothing new, nothing re-awarded


def test_the_answer_response_is_unchanged_by_awarding(started, seeded):
    p1 = practice(seeded)[0]
    body = {"submission_id": new_id(), "answer": correct_answer(p1)}
    first = started.post(f"/questions/{p1.id}/answer", json=body)
    replay = started.post(f"/questions/{p1.id}/answer", json=body)
    assert first.json() == replay.json() and set(first.json()) == {"result", "explanation", "xp_awarded", "attempt_number"}
    assert earned_rows(seeded) >= 1


def test_xp_thresholds_and_progress_toward_the_next_achievement(started, seeded):
    user, (p1, p2, p3, p4) = uid(seeded), practice(seeded)
    now = datetime.now(timezone.utc)
    put_answer(seeded, user, p1, now - timedelta(hours=2), xp=10)
    put_answer(seeded, user, p2, now - timedelta(hours=1), xp=10)
    data = by_code(started)
    assert data["century"]["current"] == 20 and data["century"]["percent"] == 20 and data["century"]["earned"] is False
    mutate(seeded, lambda db: db.add(ChallengeAttempt(
        user_id=user, unit_id=uuid.UUID(unit_id_of(seeded, "greetings")), attempt_id=uuid.uuid4(), attempt_number=1, correct_count=5, total_count=5,
        passed=True, pass_threshold_percent=70, xp_awarded=50, request_hash="h", submitted_at=now)))
    data = by_code(started)
    assert data["century"]["current"] == 70 and data["century"]["percent"] == 70 and data["century"]["earned"] is False
    assert data["high-flyer"]["current"] == 70 and data["high-flyer"]["percent"] == 28
    for question in (p3, p4, extras_q(seeded)[0]):  # 30 more XP -> exactly 100
        put_answer(seeded, user, question, now, xp=10)
    data = by_code(started)
    assert data["century"]["current"] == 100 and data["century"]["earned"] is True and data["high-flyer"]["earned"] is False


def test_streak_achievements(started, seeded):
    user, p1 = uid(seeded), practice(seeded)[0]
    now = datetime.now(timezone.utc)
    for n in range(3):
        put_answer(seeded, user, p1, now - timedelta(days=n))
    data = by_code(started)
    assert data["on-a-roll"]["earned"] is True and data["week-warrior"]["earned"] is False and data["week-warrior"]["current"] == 3


def test_passing_a_unit_with_a_perfect_score_earns_unit_and_perfectionist_through_the_activity_hook(learner, seeded):
    pass_unit(learner, seeded, "greetings")  # a perfect challenge: no GET /achievements call needed
    assert earned_rows(seeded) >= 2
    data = by_code(learner)
    assert data["unit-complete"]["earned"] and data["perfectionist"]["earned"] and not data["path-finder"]["earned"]
    assert data["path-finder"]["current"] == 1


def test_a_failed_challenge_earns_nothing(started, seeded):
    assert challenge(started, seeded, "greetings", correct_count=0).json()["passed"] is False
    data = by_code(started)
    assert not data["unit-complete"]["earned"] and not data["perfectionist"]["earned"]


def test_vocabulary_achievements(learner, seeded):
    start(learner, seeded, "greetings")
    assert by_code(learner)["word-collector"]["current"] == 8 and not by_code(learner)["word-collector"]["earned"]
    pass_unit(learner, seeded, "greetings")
    start(learner, seeded, "introductions")  # 16 words met
    assert by_code(learner)["word-collector"]["earned"] and not by_code(learner)["vocabulary-builder"]["earned"]
    pass_unit(learner, seeded, "introductions")
    start(learner, seeded, "people-and-family")  # 25 words
    assert by_code(learner)["vocabulary-builder"]["earned"]


def test_word_master_needs_five_mastered_words(started, seeded):
    user, (p1, p2, p3, p4) = uid(seeded), practice(seeded)
    now = datetime.now(timezone.utc)
    for n in range(3):
        put_answer(seeded, user, p3, now - timedelta(minutes=10 - n))  # the matching question masters Hallo, Danke, Tschüss, Bitte
    assert by_code(started)["word-master"]["current"] == 4 and not by_code(started)["word-master"]["earned"]
    for n in range(3):
        put_answer(seeded, user, p4, now - timedelta(minutes=5 - n))  # Guten Morgen is the fifth
    assert by_code(started)["word-master"]["earned"]


def test_earned_achievements_are_never_revoked(started, seeded):
    user, p3 = uid(seeded), practice(seeded)[2]
    now = datetime.now(timezone.utc)
    for n in range(3):
        put_answer(seeded, user, p3, now - timedelta(minutes=10 - n))
    answer(started, practice(seeded)[0], True)
    assert by_code(started)["first-steps"]["earned"]
    mutate(seeded, lambda db: setattr(db.scalar(__import__("sqlalchemy").select(__import__("app.models.course", fromlist=["Unit"]).Unit).where(
        __import__("app.models.course", fromlist=["Unit"]).Unit.slug == "greetings")), "is_published", False))
    assert by_code(started)["first-steps"]["earned"] is True  # the metric may drop with the content; the badge stays


def test_inactive_and_unknown_metric_definitions_are_ignored(started, seeded):
    p1 = practice(seeded)[0]
    answer(started, p1, True)
    mutate(seeded, lambda db: (db.add(Achievement(code="odd", name="Odd", description="x", metric="not_a_metric", threshold=1)),
                               setattr(db.scalar(select(Achievement).where(Achievement.code == "warming-up")), "is_active", False)))
    body = listing(started)
    codes = {a["code"] for a in body["achievements"]}
    assert "warming-up" not in codes and "odd" in codes and body["total_count"] == 13
    assert by_code(started)["odd"]["earned"] is False and by_code(started)["odd"]["current"] == 0
    assert earned_rows(seeded) == 1


def test_learners_do_not_share_achievements(client, seeded):
    onboard(client, "alice-token", unlock_all=False)
    start(client, seeded, "greetings")
    answer(client, practice(seeded)[0], True)
    assert by_code(client)["first-steps"]["earned"]
    onboard(client, "bob-token", unlock_all=False)
    assert listing(client)["earned_count"] == 0


# --- dashboard block (read-only) -------------------------------------------------------------------------------------

def test_dashboard_block_for_a_new_learner(learner):
    block = learner.get("/dashboard").json()["achievements"]
    assert block["earned_count"] == 0 and block["total_count"] == 13 and block["recent"] == []
    assert block["next"]["percent"] == 0 and set(block["next"]) == {"code", "name", "icon", "current", "threshold", "percent"}


def test_dashboard_shows_recent_and_next_and_never_awards(started, seeded):
    user, p1 = uid(seeded), practice(seeded)[0]
    put_answer(seeded, user, p1, datetime.now(timezone.utc) - timedelta(minutes=1))  # satisfies first-steps, but nobody evaluated yet
    assert started.get("/dashboard").json()["achievements"]["earned_count"] == 0  # reading the dashboard does not award
    assert earned_rows(seeded) == 0
    listing(started)  # GET /achievements evaluates
    block = started.get("/dashboard").json()["achievements"]
    assert block["earned_count"] == 1 and [r["code"] for r in block["recent"]] == ["first-steps"]
    # the closest unearned achievement: Word Collector (8 of 10 words met by starting the unit) beats Warming Up (1 of 10)
    assert block["next"]["code"] == "word-collector" and block["next"]["percent"] == 80 and block["next"]["current"] == 8


def test_a_failure_while_awarding_never_breaks_the_answer(started, seeded, monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("database exploded with secret detail")

    monkeypatch.setattr(achievements_module, "evaluate", boom)
    p1 = practice(seeded)[0]
    response = started.post(f"/questions/{p1.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(p1)})
    assert response.status_code == 200 and response.json()["result"] == "correct" and "secret" not in response.text
    assert started.get("/progress").status_code == 200  # the session is still usable (rolled back cleanly)


# --- idempotency primitives ----------------------------------------------------------------------------------------------

def test_the_primary_key_makes_a_duplicate_award_impossible(started, seeded):
    p1 = practice(seeded)[0]
    answer(started, p1, True)
    user = uid(seeded)
    with seeded() as db:
        achievement_id = db.scalar(select(Achievement.id).where(Achievement.code == "first-steps"))
        assert insert_ignore(db, UserAchievement, [{"user_id": user, "achievement_id": achievement_id}], ["user_id", "achievement_id"]) == 0
        db.add(UserAchievement(user_id=user, achievement_id=achievement_id))
        with pytest.raises(IntegrityError):
            db.commit()


def test_responses_carry_no_answer_data(started, seeded):
    answer(started, practice(seeded)[0], True)
    for path in ("/achievements", "/dashboard"):
        response = started.get(path)
        assert find_leaks(response.json()) == []
        assert not any(q.explanation and q.explanation in response.text for q in questions_of(seeded, "greetings"))
