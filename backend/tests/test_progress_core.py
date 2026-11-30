"""Core Feature 05 tests: scoring rules, database constraints, migration SQL and a happy-path flow.

MOCKED: in-memory SQLite with enforced foreign keys and a fake Google verifier. This is not a real
PostgreSQL or Neon verification (see feature-05-spec.md section 13.7 for what SQLite cannot verify).
"""
import io
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import select, update
from sqlalchemy.dialects import postgresql
from sqlalchemy.exc import IntegrityError
from sqlalchemy.schema import CreateTable

from app.db.base import Base
from app.models.course import Unit
from app.models.progress import ChallengeAttempt, QuestionAnswer, UnitProgress, UserVocabulary
from app.models.user import User
from app.services.progress import passes, percent_half_up
from tests.content_fixtures import client, onboard, seeded, session_factory, verifier  # noqa: F401
from tests.progress_helpers import challenge_body, correct_answer, new_id, questions_of, unit_id_of, wrong_answer

BACKEND = Path(__file__).resolve().parent.parent
NEW_TABLES = {"unit_progress", "challenge_attempts", "question_answers", "user_vocabulary"}


# --- scoring rules (pure) -------------------------------------------------------------------------------

@pytest.mark.parametrize(
    "correct,total,threshold,expected",
    [(7, 10, 70, True), (6, 10, 70, False), (6, 9, 70, False), (7, 9, 70, True), (14, 20, 70, True),
     (4, 5, 80, True), (3, 5, 80, False), (3, 5, 60, True), (0, 5, 70, False), (5, 5, 100, True), (4, 5, 100, False),
     (2, 3, 66, True), (2, 3, 67, False)],
)
def test_pass_rule_uses_exact_integer_comparison(correct, total, threshold, expected):
    assert passes(correct, total, threshold) is expected


@pytest.mark.parametrize("correct,total,expected", [(1, 8, 13), (1, 3, 33), (2, 3, 67), (7, 10, 70), (0, 4, 0), (4, 4, 100), (1, 200, 1)])
def test_displayed_percent_rounds_half_up(correct, total, expected):
    assert percent_half_up(correct, total) == expected


def test_rounding_never_decides_a_pass():
    # 66.67% displays as 67 but must not pass a 67% threshold: 2*100 < 67*3.
    assert percent_half_up(2, 3) == 67
    assert passes(2, 3, 67) is False


# --- database constraints (SQLite with enforced foreign keys) -------------------------------------------------

def _user_and_unit(factory):
    with factory() as db:
        user = User(google_sub="s", name="n", email="e@x.com")
        db.add(user)
        db.commit()
        return user.id, db.scalar(select(Unit.id).limit(1))


def test_challenge_attempt_pass_flag_must_match_the_integer_rule(seeded):
    user_id, unit_id = _user_and_unit(seeded)
    with seeded() as db:
        db.add(ChallengeAttempt(user_id=user_id, unit_id=unit_id, attempt_id=uuid.uuid4(), attempt_number=1,
                                correct_count=3, total_count=5, passed=True, pass_threshold_percent=70, xp_awarded=0,
                                request_hash="h"))
        with pytest.raises(IntegrityError):
            db.commit()


def test_challenge_xp_requires_a_pass(seeded):
    user_id, unit_id = _user_and_unit(seeded)
    with seeded() as db:
        db.add(ChallengeAttempt(user_id=user_id, unit_id=unit_id, attempt_id=uuid.uuid4(), attempt_number=1,
                                correct_count=1, total_count=5, passed=False, pass_threshold_percent=70, xp_awarded=50,
                                request_hash="h"))
        with pytest.raises(IntegrityError):
            db.commit()


def test_xp_for_a_challenge_can_only_be_awarded_once_per_unit(seeded):
    user_id, unit_id = _user_and_unit(seeded)
    with seeded() as db:
        for number in (1, 2):
            db.add(ChallengeAttempt(user_id=user_id, unit_id=unit_id, attempt_id=uuid.uuid4(), attempt_number=number,
                                    correct_count=5, total_count=5, passed=True, pass_threshold_percent=70,
                                    xp_awarded=50, request_hash="h"))
        with pytest.raises(IntegrityError):
            db.commit()


def test_xp_for_a_question_can_only_be_awarded_once(seeded):
    user_id, _ = _user_and_unit(seeded)
    question = questions_of(seeded, "greetings", challenge=False)[0]
    with seeded() as db:
        for number in (1, 2):
            db.add(QuestionAnswer(user_id=user_id, question_id=question.id, submission_id=uuid.uuid4(), attempt_number=number,
                                  answer={"option_id": "x"}, is_correct=True, xp_awarded=10, request_hash="h"))
        with pytest.raises(IntegrityError):
            db.commit()


def test_answer_needs_exactly_one_source_and_xp_only_when_correct(seeded):
    user_id, _ = _user_and_unit(seeded)
    question = questions_of(seeded, "greetings", challenge=False)[0]
    base = dict(user_id=user_id, question_id=question.id, attempt_number=1, answer={}, request_hash="h")
    for extra in (dict(), dict(is_correct=False, xp_awarded=10, submission_id=uuid.uuid4())):
        with seeded() as db:
            db.add(QuestionAnswer(**base, **extra))
            with pytest.raises(IntegrityError):
                db.commit()


def test_progress_rows_are_unique_per_user_and_unit_and_passed_needs_completed(seeded):
    user_id, unit_id = _user_and_unit(seeded)
    with seeded() as db:
        db.add(UnitProgress(user_id=user_id, unit_id=unit_id))
        db.commit()
    with seeded() as db:
        db.add(UnitProgress(user_id=user_id, unit_id=unit_id))
        with pytest.raises(IntegrityError):
            db.commit()
    with seeded() as db:
        row = db.get(UnitProgress, (user_id, unit_id))
        row.passed_at = datetime.now(timezone.utc)  # passed but never completed
        with pytest.raises(IntegrityError):
            db.commit()


def test_foreign_keys_are_enforced_for_progress_tables(seeded):
    _, unit_id = _user_and_unit(seeded)
    with seeded() as db:
        db.add(UnitProgress(user_id=uuid.uuid4(), unit_id=unit_id))  # no such user
        with pytest.raises(IntegrityError):
            db.commit()


# --- migration 0004 (offline SQL; never touches a database) ------------------------------------------------------

def _config(buffer):
    cfg = Config(str(BACKEND / "alembic.ini"), output_buffer=buffer)
    cfg.set_main_option("script_location", str(BACKEND / "alembic"))
    return cfg


def test_0004_sql_is_additive_and_creates_the_four_tables():
    buffer = io.StringIO()
    command.upgrade(_config(buffer), "0003:0004", sql=True)
    sql = buffer.getvalue()
    for table in NEW_TABLES:
        assert f"CREATE TABLE {table} " in sql
    assert "JSONB" in sql  # real JSONB on PostgreSQL
    assert "WHERE xp_awarded > 0" in sql  # partial unique indexes
    assert "ck_challenge_attempts_passed_matches_rule" in sql
    assert not [line for line in sql.splitlines() if line.strip().startswith(("DROP", "DELETE", "TRUNCATE", "ALTER", "INSERT INTO users", "INSERT INTO unit"))]


def test_0004_downgrade_only_drops_its_own_tables():
    buffer = io.StringIO()
    command.downgrade(_config(buffer), "0004:0003", sql=True)
    dropped = set(re.findall(r"DROP TABLE (\w+)", buffer.getvalue()))
    assert dropped == NEW_TABLES


def test_models_and_migration_agree_on_constraint_and_index_names():
    buffer = io.StringIO()
    command.upgrade(_config(buffer), "0003:0004", sql=True)
    sql = buffer.getvalue()
    migration_names = set(re.findall(r"CONSTRAINT (\w+)", sql)) | set(re.findall(r"CREATE (?:UNIQUE )?INDEX (\w+)", sql))
    model_names = set()
    for table in Base.metadata.sorted_tables:
        if table.name in NEW_TABLES:
            model_names |= set(re.findall(r"CONSTRAINT (\w+)", str(CreateTable(table).compile(dialect=postgresql.dialect()))))
            model_names |= {ix.name for ix in table.indexes}
    assert model_names == migration_names, (model_names ^ migration_names)
    assert all(len(name) <= 63 for name in migration_names)  # PostgreSQL identifier limit


# --- happy-path flow through the API ---------------------------------------------------------------------------------

@pytest.fixture
def learner(client, seeded):
    onboard(client, unlock_all=False)
    return client


def _units(client):
    return {u["slug"]: u for u in client.get("/progress").json()["courses"][0]["units"]}


def test_new_learner_has_only_the_first_unit_available(learner):
    units = list(_units(learner).values())
    assert [u["status"] for u in units] == ["available", "locked", "locked"]
    assert [u["is_locked"] for u in units] == [False, True, True]


def test_locked_unit_is_refused_everywhere(learner, seeded):
    locked = unit_id_of(seeded, "introductions")
    assert learner.get(f"/units/{locked}").status_code == 403
    assert learner.get(f"/units/{locked}/questions").status_code == 403
    assert learner.post(f"/units/{locked}/start").status_code == 403
    assert learner.get(f"/units/{locked}").json() == {"detail": "Unit locked"}


def test_full_learning_flow_unlocks_the_next_unit_and_awards_xp_once(learner, seeded):
    first = unit_id_of(seeded, "greetings")
    started = learner.post(f"/units/{first}/start")
    assert started.status_code == 200 and started.json()["status"] == "in_progress"

    practice = questions_of(seeded, "greetings", challenge=False)
    wrong = learner.post(f"/questions/{practice[0].id}/answer", json={"submission_id": new_id(), "answer": wrong_answer(practice[0])})
    assert wrong.json()["result"] == "incorrect" and wrong.json()["xp_awarded"] == 0
    right = learner.post(f"/questions/{practice[0].id}/answer", json={"submission_id": new_id(), "answer": correct_answer(practice[0])})
    assert right.json() == {"result": "correct", "explanation": practice[0].explanation, "xp_awarded": 10, "attempt_number": 2}
    again = learner.post(f"/questions/{practice[0].id}/answer", json={"submission_id": new_id(), "answer": correct_answer(practice[0])})
    assert again.json()["xp_awarded"] == 0 and again.json()["attempt_number"] == 3

    challenge = questions_of(seeded, "greetings", challenge=True)
    failed = learner.post(f"/units/{first}/challenge", json=challenge_body(challenge, correct_count=2))
    assert failed.status_code == 200
    assert failed.json()["passed"] is False and failed.json()["xp_awarded"] == 0 and failed.json()["next_unit"] is None
    assert _units(learner)["introductions"]["status"] == "locked"  # a failed attempt does not unlock

    passed = learner.post(f"/units/{first}/challenge", json=challenge_body(challenge))
    assert passed.json()["passed"] is True and passed.json()["xp_awarded"] == 50 and passed.json()["attempt_number"] == 2
    assert passed.json()["next_unit"]["title"] == "Introductions"
    assert _units(learner)["introductions"]["status"] == "available"

    retake = learner.post(f"/units/{first}/challenge", json=challenge_body(challenge, correct_count=0))
    assert retake.json()["passed"] is False and retake.json()["attempt_number"] == 3
    after = _units(learner)["greetings"]
    assert after["passed"] is True and after["status"] == "completed"  # a pass is permanent
    assert after["last_score"]["correct"] == 0 and after["attempts_count"] == 3
    assert _units(learner)["introductions"]["status"] == "available"  # and the next unit stays unlocked

    again = learner.post(f"/units/{first}/challenge", json=challenge_body(challenge))
    assert again.json()["passed"] is True and again.json()["xp_awarded"] == 0  # no second 50 XP


def test_start_records_vocabulary_and_vocabulary_endpoint_lists_it(learner, seeded):
    assert learner.get("/vocabulary").json()["total"] == 0  # GET never creates records
    learner.post(f"/units/{unit_id_of(seeded, 'greetings')}/start")
    learner.post(f"/units/{unit_id_of(seeded, 'greetings')}/start")  # idempotent
    page = learner.get("/vocabulary").json()
    assert page["total"] == 8 and len(page["items"]) == 8
    words = [i["word"] for i in page["items"]]
    assert words == sorted(words, key=lambda w: (w.lower(), w))
    assert page["items"][0].keys() == {"id", "word", "pronunciation", "audio_ref", "meaning", "meaning_language", "is_fallback", "status", "last_reviewed_at"}
    with seeded() as db:
        assert db.query(UserVocabulary).count() == 8
