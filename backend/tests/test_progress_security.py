"""Feature 05 security tests: authentication, isolation, hidden content, answer-leak scanner, error hygiene,
transaction consistency and read-only GETs.

Written by an independent tester against .claude/spec/feature-05-spec.md section 13.
MOCKED: in-memory SQLite (foreign keys enforced) and a fake Google verifier. Not a PostgreSQL / Neon / real-Google
verification; true concurrency, FOR UPDATE locking and JSONB behaviour cannot be exercised here.
"""
import json
import re
import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_google_verifier
from app.core.config import get_settings
from app.db.session import get_db
from app.main import create_app
from app.models.course import Course, Section, Unit
from app.models.progress import ChallengeAttempt, QuestionAnswer, UnitProgress, UserVocabulary
from app.models.question import Question, QuestionOption
from app.models.user import User
from app.services import progress as progress_service
from tests.content_fixtures import client, login, onboard, seeded, session_factory, verifier  # noqa: F401
from tests.progress_helpers import challenge_body, correct_answer, new_id, questions_of, unit_id_of, wrong_answer

NEW_TABLES = (UnitProgress, ChallengeAttempt, QuestionAnswer, UserVocabulary)


# --- helpers -----------------------------------------------------------------------------------------------

def count(factory, model) -> int:
    with factory() as db:
        return db.scalar(select(func.count()).select_from(model))


def counts(factory) -> dict:
    return {m.__tablename__: count(factory, m) for m in NEW_TABLES}


EMPTY = {m.__tablename__: 0 for m in NEW_TABLES}


def table_rows(factory) -> dict:
    """Full content of every new table (to prove GET requests change nothing, not even timestamps)."""
    with factory() as db:
        return {m.__tablename__: sorted(map(repr, db.execute(select(m.__table__)).all())) for m in NEW_TABLES}


def xp_total(factory) -> int:
    with factory() as db:
        return (db.scalar(select(func.coalesce(func.sum(QuestionAnswer.xp_awarded), 0))) or 0) + (
            db.scalar(select(func.coalesce(func.sum(ChallengeAttempt.xp_awarded), 0))) or 0
        )


def mutate(factory, fn):
    with factory() as db:
        fn(db)
        db.commit()


def unit_row(db, slug) -> Unit:
    return db.scalar(select(Unit).where(Unit.slug == slug))


def start(client, factory, slug):
    return client.post(f"/units/{unit_id_of(factory, slug)}/start")


def challenge(client, factory, slug, correct_count=None, attempt_id=None):
    qs = questions_of(factory, slug, challenge=True)
    return client.post(
        f"/units/{unit_id_of(factory, slug)}/challenge",
        json=challenge_body(qs, correct_count=correct_count, attempt_id=attempt_id),
    )


def pass_unit(client, factory, slug):
    assert start(client, factory, slug).status_code == 200
    response = challenge(client, factory, slug)
    assert response.status_code == 200 and response.json()["passed"] is True
    return response.json()


def progress_units(client) -> dict:
    return {u["slug"]: u for u in client.get("/progress").json()["courses"][0]["units"]}


def user_id_of(factory, sub) -> uuid.UUID:
    with factory() as db:
        return db.scalar(select(User.id).where(User.google_sub == sub))


@pytest.fixture
def learner(client, seeded):
    onboard(client, unlock_all=False)
    return client


@pytest.fixture
def veteran(client, seeded):
    onboard(client, unlock_all=True)
    return client


# =====================================================================================================
# (12) Authentication, disabled accounts, onboarding
# =====================================================================================================

def _endpoint_calls():
    unit, question = new_id(), new_id()
    answer = {"submission_id": new_id(), "answer": {"option_id": new_id()}}
    chal = {"attempt_id": new_id(), "answers": [{"question_id": new_id(), "answer": {"option_id": new_id()}}]}
    return {
        "start": ("POST", f"/units/{unit}/start", None),
        "answer": ("POST", f"/questions/{question}/answer", answer),
        "challenge": ("POST", f"/units/{unit}/challenge", chal),
        "complete": ("POST", f"/units/{unit}/complete", None),
        "progress": ("GET", "/progress", None),
        "progress_filtered": ("GET", f"/progress?course_id={new_id()}", None),
        "vocabulary": ("GET", "/vocabulary", None),
        "unit": ("GET", f"/units/{unit}", None),
        "unit_questions": ("GET", f"/units/{unit}/questions", None),
        "courses": ("GET", "/courses", None),
        "sections": ("GET", "/sections", None),
    }


ENDPOINT_NAMES = list(_endpoint_calls())


def call(client, name):
    method, path, body = _endpoint_calls()[name]
    return client.request(method, path, json=body)


def set_session(client, token):
    client.cookies.clear()
    client.cookies.set(get_settings().session_cookie_name, token)


@pytest.mark.parametrize("name", ENDPOINT_NAMES)
def test_no_session_cookie_is_401(client, seeded, name):
    client.cookies.clear()
    response = call(client, name)
    assert response.status_code == 401 and response.json() == {"detail": "Not authenticated"}


@pytest.mark.parametrize("name", ENDPOINT_NAMES)
def test_garbage_session_cookie_is_401(client, seeded, name):
    set_session(client, "garbage")
    assert call(client, name).status_code == 401


@pytest.mark.parametrize("name", ENDPOINT_NAMES)
def test_expired_session_token_is_401(client, seeded, name):
    user_id = login(client)["id"]
    expired = jwt.encode(
        {"sub": user_id, "iat": datetime.now(timezone.utc) - timedelta(hours=2), "exp": datetime.now(timezone.utc) - timedelta(hours=1)},
        get_settings().jwt_secret.get_secret_value(), algorithm="HS256",
    )
    set_session(client, expired)
    assert call(client, name).status_code == 401


@pytest.mark.parametrize("name", ["start", "answer", "challenge", "complete"])
def test_authentication_is_checked_before_the_request_body(client, seeded, name):
    client.cookies.clear()
    method, path, _ = _endpoint_calls()[name]
    assert client.request(method, path, json={"garbage": True}).status_code == 401


@pytest.mark.parametrize("name", ENDPOINT_NAMES)
def test_disabled_account_gets_403_account_disabled(client, seeded, name):
    onboard(client, unlock_all=False)

    def disable(db):
        db.scalar(select(User)).status = "disabled"
    mutate(seeded, disable)
    response = call(client, name)
    assert response.status_code == 403 and response.json() == {"detail": "Account disabled"}


@pytest.mark.parametrize("name", ENDPOINT_NAMES)
def test_signed_in_user_without_onboarding_gets_403_onboarding_required(client, seeded, name):
    login(client)
    response = call(client, name)
    assert response.status_code == 403 and response.json() == {"detail": "Onboarding required"}
    assert counts(seeded) == EMPTY


def test_a_user_disabled_mid_session_loses_access_and_nothing_is_written(client, seeded):
    onboard(client, unlock_all=False)
    start(client, seeded, "greetings")
    before = table_rows(seeded)

    def disable(db):
        db.scalar(select(User)).status = "disabled"
    mutate(seeded, disable)
    q = questions_of(seeded, "greetings", challenge=False)[0]
    assert client.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)}).status_code == 403
    assert challenge(client, seeded, "greetings").status_code == 403
    assert table_rows(seeded) == before


# =====================================================================================================
# (13) Isolation between users and untrusted input
# =====================================================================================================

def test_progress_answers_attempts_xp_and_vocabulary_are_per_user(client, seeded):
    onboard(client, "alice-token", unlock_all=False)
    pass_unit(client, seeded, "greetings")
    q = questions_of(seeded, "greetings", challenge=False)[0]
    shared_submission, shared_attempt = new_id(), new_id()
    a_answer = client.post(f"/questions/{q.id}/answer", json={"submission_id": shared_submission, "answer": correct_answer(q)}).json()
    alice_progress = client.get("/progress").json()
    alice_vocab = client.get("/vocabulary").json()
    assert a_answer["xp_awarded"] == 10

    onboard(client, "bob-token", unlock_all=False)  # login() clears the cookie jar first
    bob_units = progress_units(client)
    assert [u["status"] for u in bob_units.values()] == ["available", "locked", "locked"]
    assert all(u["attempts_count"] == 0 and u["last_score"] is None and not u["passed"] for u in bob_units.values())
    assert client.get("/vocabulary").json()["total"] == 0
    assert client.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)}).status_code == 409  # bob has not started
    assert client.post(f"/units/{unit_id_of(seeded, 'introductions')}/start").status_code == 403  # alice's unlock is not bob's

    start(client, seeded, "greetings")
    # Bob re-uses ALICE's idempotency key with a different payload: it is simply his own first submission.
    b_answer = client.post(f"/questions/{q.id}/answer", json={"submission_id": shared_submission, "answer": wrong_answer(q)})
    assert b_answer.status_code == 200
    assert b_answer.json() == {"result": "incorrect", "explanation": q.explanation, "xp_awarded": 0, "attempt_number": 1}
    b_chal = challenge(client, seeded, "greetings", attempt_id=shared_attempt)
    a_attempt = b_chal.json()
    assert b_chal.status_code == 200 and a_attempt["attempt_number"] == 1 and a_attempt["xp_awarded"] == 50

    alice_id, bob_id = user_id_of(seeded, "google-sub-alice"), user_id_of(seeded, "google-sub-bob")
    with seeded() as db:
        for uid, attempts, answers in ((alice_id, 1, 1 + 5), (bob_id, 1, 1 + 5)):
            assert db.scalar(select(func.count()).select_from(ChallengeAttempt).where(ChallengeAttempt.user_id == uid)) == attempts
            assert db.scalar(select(func.count()).select_from(QuestionAnswer).where(QuestionAnswer.user_id == uid)) == answers
        assert db.scalar(select(func.sum(QuestionAnswer.xp_awarded)).where(QuestionAnswer.user_id == alice_id)) == 10
        assert db.scalar(select(func.sum(QuestionAnswer.xp_awarded)).where(QuestionAnswer.user_id == bob_id)) in (0, None)
        assert db.scalar(select(func.sum(ChallengeAttempt.xp_awarded)).where(ChallengeAttempt.user_id == bob_id)) == 50
        assert db.scalar(select(func.count()).select_from(UserVocabulary).where(UserVocabulary.user_id == bob_id)) == 8

    client.cookies.clear()
    login(client, "alice-token")
    assert client.get("/progress").json() == alice_progress  # bob's activity changed nothing for alice
    assert client.get("/vocabulary").json() == alice_vocab
    replay = client.post(f"/questions/{q.id}/answer", json={"submission_id": shared_submission, "answer": correct_answer(q)}).json()
    assert replay == a_answer  # alice's stored result, not bob's


def test_bob_never_sees_alices_data_in_progress_or_vocabulary(client, seeded):
    onboard(client, "alice-token", unlock_all=False)
    pass_unit(client, seeded, "greetings")
    alice_ids = {i["id"] for i in client.get("/vocabulary", params={"limit": 100}).json()["items"]}
    assert len(alice_ids) == 8
    onboard(client, "bob-token", unlock_all=False)
    start(client, seeded, "greetings")
    bob = client.get("/vocabulary", params={"limit": 100}).json()
    assert {i["id"] for i in bob["items"]} == alice_ids  # same words (shared content), but bob's own history
    onboard_text = json.dumps(client.get("/progress").json())
    assert "alice" not in onboard_text.lower()
    assert progress_units(client)["greetings"]["attempts_count"] == 0
    assert progress_units(client)["introductions"]["status"] == "locked"


INJECTED = {
    "user_id": str(uuid.uuid4()), "role": "admin", "score": 100, "passed": True, "correct": True, "is_correct": True,
    "is_unlocked": True, "xp": 999, "status": "completed",
}


@pytest.mark.parametrize("field", list(INJECTED))
def test_extra_fields_in_any_request_body_are_422_and_store_nothing(learner, seeded, field):
    start(learner, seeded, "greetings")
    q = questions_of(seeded, "greetings", challenge=False)[0]
    unit = unit_id_of(seeded, "greetings")
    before = table_rows(seeded)
    extra = {field: INJECTED[field]}
    base_answer = {"submission_id": new_id(), "answer": correct_answer(q)}
    chal = challenge_body(questions_of(seeded, "greetings", challenge=True))
    bodies = {
        f"/questions/{q.id}/answer": [
            {**base_answer, **extra},
            {"submission_id": new_id(), "answer": {**correct_answer(q), **extra}},
        ],
        f"/units/{unit}/challenge": [
            {**chal, **extra},
            {**chal, "answers": [{**chal["answers"][0], **extra}, *chal["answers"][1:]]},
            {**chal, "answers": [{**chal["answers"][0], "answer": {**chal["answers"][0]["answer"], **extra}}, *chal["answers"][1:]]},
        ],
    }
    for path, variants in bodies.items():
        for body in variants:
            response = learner.post(path, json=body)
            assert response.status_code == 422, (field, path, response.text)
    assert table_rows(seeded) == before
    assert xp_total(seeded) == 0


def test_bodyless_endpoints_ignore_client_supplied_state(learner, seeded):
    locked = unit_id_of(seeded, "introductions")
    claim = {**INJECTED, "user_id": str(user_id_of(seeded, "google-sub-alice"))}
    assert learner.post(f"/units/{locked}/start", json=claim).status_code == 403
    assert learner.post(f"/units/{locked}/complete", json=claim).status_code == 403
    first = learner.post(f"/units/{unit_id_of(seeded, 'greetings')}/start", json=claim)
    assert first.status_code == 200 and first.json()["status"] == "in_progress" and first.json()["passed"] is False
    done = learner.post(f"/units/{unit_id_of(seeded, 'greetings')}/complete", json=claim)
    assert done.status_code == 409  # greetings has a challenge; the claimed 'status/passed' did nothing
    assert progress_units(learner)["greetings"]["passed"] is False and progress_units(learner)["introductions"]["status"] == "locked"
    alice = user_id_of(seeded, "google-sub-alice")
    with seeded() as db:
        assert {row.user_id for row in db.scalars(select(UnitProgress))} == {alice}


def test_user_id_query_parameters_are_ignored(client, seeded):
    onboard(client, "bob-token", unlock_all=False)
    pass_unit(client, seeded, "greetings")
    bob_id = str(user_id_of(seeded, "google-sub-bob"))
    onboard(client, "alice-token", unlock_all=False)
    start(client, seeded, "greetings")
    plain_progress, plain_vocab = client.get("/progress").json(), client.get("/vocabulary").json()
    spoof = {"user_id": bob_id, "role": "admin", "is_unlocked": "true"}
    assert client.get("/progress", params=spoof).json() == plain_progress
    assert client.get("/vocabulary", params=spoof).json() == plain_vocab
    assert progress_units(client)["introductions"]["status"] == "locked"
    assert client.post(f"/units/{unit_id_of(seeded, 'introductions')}/start", params=spoof).status_code == 403
    q = questions_of(seeded, "greetings", challenge=False)[0]
    response = client.post(f"/questions/{q.id}/answer", params=spoof, json={"submission_id": new_id(), "answer": correct_answer(q)})
    assert response.status_code == 200
    alice = user_id_of(seeded, "google-sub-alice")
    with seeded() as db:
        owners = {r.user_id for r in db.scalars(select(QuestionAnswer).where(QuestionAnswer.challenge_attempt_id.is_(None)))}
    assert owners == {alice}  # the practice answer belongs to the signed-in user, not the spoofed user_id


def test_a_learner_cannot_gain_xp_or_unlock_by_calling_endpoints_in_the_wrong_order(learner, seeded):
    q = questions_of(seeded, "greetings", challenge=False)[0]
    assert learner.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)}).status_code == 409
    assert challenge(learner, seeded, "greetings").status_code == 409
    assert learner.post(f"/units/{unit_id_of(seeded, 'greetings')}/complete").status_code == 409
    assert counts(seeded) == EMPTY and xp_total(seeded) == 0


# =====================================================================================================
# (14) Unpublished / other-language content cannot be used
# =====================================================================================================

def _unit_calls(unit_id, question):
    answer = {"submission_id": new_id(), "answer": correct_answer(question)}
    chal = challenge_body(questions_of_cache["challenge"])
    return {
        "start": ("POST", f"/units/{unit_id}/start", None),
        "challenge": ("POST", f"/units/{unit_id}/challenge", chal),
        "complete": ("POST", f"/units/{unit_id}/complete", None),
        "get_unit": ("GET", f"/units/{unit_id}", None),
        "get_questions": ("GET", f"/units/{unit_id}/questions", None),
    }


questions_of_cache: dict = {}


@pytest.fixture
def cache(seeded):
    questions_of_cache["challenge"] = questions_of(seeded, "greetings", challenge=True)
    questions_of_cache["practice"] = questions_of(seeded, "greetings", challenge=False)
    yield questions_of_cache
    questions_of_cache.clear()


UNIT_CALLS = ["start", "challenge", "complete", "get_unit", "get_questions"]


def _hide(db, kind):
    unit = unit_row(db, "greetings")
    section = db.get(Section, unit.section_id)
    {"unit": unit, "section": section, "course": db.get(Course, section.course_id)}[kind].is_published = False


@pytest.mark.parametrize("call_name", UNIT_CALLS)
@pytest.mark.parametrize("kind", ["unit", "section", "course"])
def test_unpublished_unit_section_or_course_is_404_even_for_a_fully_unlocked_learner(veteran, seeded, cache, kind, call_name):
    q = cache["practice"][0]
    unit = unit_id_of(seeded, "greetings")
    mutate(seeded, lambda db: _hide(db, kind))
    method, path, body = _unit_calls(unit, q)[call_name]
    hidden = veteran.request(method, path, json=body)
    method, path, body = _unit_calls(new_id(), q)[call_name]
    unknown = veteran.request(method, path, json=body)
    assert hidden.status_code == 404, hidden.text
    assert unknown.status_code == 404
    assert hidden.json() == unknown.json()  # existence is not revealed
    assert counts(seeded)["challenge_attempts"] == 0


@pytest.mark.parametrize("kind", ["unit", "section", "course"])
def test_hidden_content_never_appears_in_progress_even_when_unlocked(veteran, seeded, kind):
    mutate(seeded, lambda db: _hide(db, kind))
    slugs = [u["slug"] for c in veteran.get("/progress").json()["courses"] for u in c["units"]]
    assert "greetings" not in slugs and (kind == "unit") == bool(slugs)


@pytest.mark.parametrize("kind", ["unit", "section", "course"])
def test_questions_of_hidden_content_cannot_be_answered(veteran, seeded, cache, kind):
    q = cache["practice"][0]
    mutate(seeded, lambda db: _hide(db, kind))
    response = veteran.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)})
    assert response.status_code == 404
    assert count(seeded, QuestionAnswer) == 0


@pytest.mark.parametrize("kind", ["unit", "section", "course"])
def test_hidden_questions_look_exactly_like_unknown_questions(veteran, seeded, cache, kind):
    q = cache["practice"][0]
    mutate(seeded, lambda db: _hide(db, kind))
    hidden = veteran.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)})
    unknown = veteran.post(f"/questions/{new_id()}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)})
    assert hidden.status_code == unknown.status_code == 404
    assert hidden.json() == unknown.json(), "404 body differs between a hidden question and an unknown one (existence leak)"


def test_unpublished_question_looks_exactly_like_an_unknown_question(veteran, seeded, cache):
    q = cache["practice"][0]
    mutate(seeded, lambda db: setattr(db.get(Question, q.id), "is_published", False))
    hidden = veteran.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)})
    unknown = veteran.post(f"/questions/{new_id()}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)})
    assert hidden.status_code == unknown.status_code == 404 and hidden.json() == unknown.json()


@pytest.mark.parametrize("call_name", UNIT_CALLS)
def test_spanish_learner_cannot_use_german_ids(client, seeded, cache, call_name):
    german_unit = unit_id_of(seeded, "greetings")
    q = cache["practice"][0]
    onboard(client, "alice-token", learning="es", unlock_all=False)
    method, path, body = _unit_calls(german_unit, q)[call_name]
    foreign = client.request(method, path, json=body)
    method, path, body = _unit_calls(new_id(), q)[call_name]
    unknown = client.request(method, path, json=body)
    assert foreign.status_code == 404 and foreign.json() == unknown.json()
    assert counts(seeded) == EMPTY


def test_spanish_learner_cannot_answer_german_questions_or_see_german_progress(client, seeded, cache):
    q = cache["practice"][0]
    chal = cache["challenge"][0]
    onboard(client, "alice-token", learning="es", unlock_all=False)
    for question in (q, chal):
        response = client.post(f"/questions/{question.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(question)})
        assert response.status_code == 404
    assert client.get("/progress").json() == {"courses": []}
    assert client.get("/vocabulary").json()["total"] == 0
    german_course = client.get("/progress?course_id=" + new_id())
    assert german_course.status_code == 404
    with seeded() as db:
        course_id = db.scalar(select(Course.id).where(Course.language_code == "de"))
    assert client.get(f"/progress?course_id={course_id}").status_code == 404
    assert counts(seeded) == EMPTY


def test_german_learner_cannot_see_other_language_course_in_progress(learner, seeded):
    def add(db):
        course = Course(slug="es-a1", language_code="es", level="A1", title="Spanish A1", is_published=True)
        section = Section(slug="s", title="S", sort_order=1, is_published=True)
        course.sections.append(section)
        section.units.append(Unit(slug="es-unit", title="Spanish unit", sort_order=1, is_published=True))
        db.add(course)
    mutate(seeded, add)
    body = learner.get("/progress").json()
    assert len(body["courses"]) == 1 and "Spanish" not in json.dumps(body)
    with seeded() as db:
        es_unit = db.scalar(select(Unit.id).where(Unit.slug == "es-unit"))
    assert learner.post(f"/units/{es_unit}/start").status_code == 404
    assert learner.get(f"/units/{es_unit}").status_code == 404


# =====================================================================================================
# (15) Answer-leak scanner
# =====================================================================================================

FORBIDDEN_KEYS = frozenset({
    "is_correct", "correct", "correct_position", "match_key", "position", "answer", "answers", "correct_answer",
    "correct_option", "correct_options", "solution", "answer_key", "request_hash", "submission_id", "attempt_id",
    "user_id", "google_sub", "email",
})


def _is_allowed(path, key, container) -> bool:
    """The ONLY exemption: `correct` inside last_score, and only when it is exactly {correct, total, percent}.
    (correct_count, result and results are not in the forbidden set at all, so they need no exemption.)"""
    return key == "correct" and bool(path) and path[-1] == "last_score" and set(container) == {"correct", "total", "percent"}


def find_leaks(node, path=()):
    """Walk any JSON structure; return the path of every forbidden key (case-insensitive) at any depth."""
    leaks = []
    if isinstance(node, dict):
        for key, value in node.items():
            here = (*path, key)
            if isinstance(key, str) and key.lower() in FORBIDDEN_KEYS and not _is_allowed(path, key, node):
                leaks.append(here)
            leaks.extend(find_leaks(value, here))
    elif isinstance(node, (list, tuple)):
        for index, item in enumerate(node):
            leaks.extend(find_leaks(item, (*path, index)))
    return leaks


def test_scanner_self_test_flags_leaks_nested_in_lists_and_dicts():
    leaky = {
        "items": [{"id": 1, "options": [{"id": 2, "text": "x", "is_correct": True}]}],
        "deep": {"a": {"b": [{"c": [{"d": {"correct_position": 2}}]}]}},
        "matching": [[{"options": [{"match_key": "pair1"}]}]],
        "results": [{"question_id": "q", "result": "correct", "answer": {"option_id": "o"}}],
        "Meta": {"Is_Correct": False, "user_id": "u", "email": "a@b.c"},
        "last_score": {"correct": 1, "total": 2, "percent": 50, "position": 1},
    }
    flagged = {leak[-1] for leak in find_leaks(leaky)}
    assert {"is_correct", "correct_position", "match_key", "answer", "Is_Correct", "user_id", "email", "position"} <= flagged
    paths = find_leaks(leaky)
    assert ("items", 0, "options", 0, "is_correct") in paths
    assert ("deep", "a", "b", 0, "c", 0, "d", "correct_position") in paths
    assert ("matching", 0, 0, "options", 0, "match_key") in paths
    assert ("results", 0, "answer") in paths


def test_scanner_exemption_is_narrow():
    assert find_leaks({"last_score": {"correct": 3, "total": 5, "percent": 60}}) == []
    assert find_leaks({"courses": [{"units": [{"last_score": {"correct": 3, "total": 5, "percent": 60}}]}]}) == []
    assert find_leaks({"last_score": None, "correct_count": 3, "results": [{"result": "correct"}]}) == []
    assert find_leaks({"last_score": {"correct": 3, "total": 5, "percent": 60, "is_correct": True}}) == [
        ("last_score", "correct"), ("last_score", "is_correct")]  # extra keys void the exemption
    assert find_leaks({"results": [{"correct": True}]}) == [("results", 0, "correct")]
    assert find_leaks({"other": {"correct": 1, "total": 2, "percent": 50}}) == [("other", "correct")]
    assert find_leaks({"last_score": [{"correct": 1, "total": 2, "percent": 50}]}) == [("last_score", 0, "correct")]


class Recorder:
    """Wraps the client and keeps every request/response pair for later scanning."""

    def __init__(self, client):
        self.client, self.log = client, []

    def __call__(self, method, path, body=None):
        response = self.client.request(method, path, json=body)
        self.log.append((method, path, json.dumps(body) if body is not None else "", response))
        return response


def solution_option_ids(factory) -> set:
    with factory() as db:
        rows = db.scalars(
            select(QuestionOption).where(
                (QuestionOption.is_correct.is_(True)) | (QuestionOption.correct_position.is_not(None)) | (QuestionOption.match_key.is_not(None))
            )
        )
        return {str(o.id) for o in rows}


@pytest.fixture
def journey(client, seeded):
    """Exercise every new/changed endpoint (success and error paths) as a learner; returns the Recorder."""
    onboard(client, "alice-token", unlock_all=False)
    r = Recorder(client)
    course_id = r("GET", "/courses").json()[0]["id"]
    first = unit_id_of(seeded, "greetings")
    r("GET", f"/courses/{course_id}")
    sections = r("GET", "/sections").json()
    r("GET", f"/sections/{sections[0]['id']}")
    r("GET", f"/units/{first}")
    r("GET", f"/units/{first}/questions")
    r("GET", f"/units/{first}/questions?challenge=true")
    r("GET", f"/units/{first}/questions?challenge=false")
    r("GET", "/progress")
    r("GET", f"/progress?course_id={course_id}")
    r("GET", "/vocabulary")
    r("POST", f"/units/{first}/start")
    practice = questions_of(seeded, "greetings", challenge=False)
    assert {q.type for q in practice} >= {"multiple_choice", "matching", "drag_drop"}
    for q in practice:
        r("POST", f"/questions/{q.id}/answer", {"submission_id": new_id(), "answer": wrong_answer(q)})
        r("POST", f"/questions/{q.id}/answer", {"submission_id": new_id(), "answer": correct_answer(q)})
    bad = practice[0]
    r("POST", f"/questions/{bad.id}/answer", {"submission_id": new_id(), "answer": {"option_ids": [new_id()]}})  # 422
    r("POST", f"/questions/{questions_of(seeded, 'greetings', challenge=True)[0].id}/answer",
      {"submission_id": new_id(), "answer": {"option_id": new_id()}})  # 409
    chal_qs = questions_of(seeded, "greetings", challenge=True)
    r("POST", f"/units/{first}/challenge", challenge_body(chal_qs, correct_count=1))  # fail
    replay_key = new_id()
    r("POST", f"/units/{first}/challenge", challenge_body(chal_qs, attempt_id=replay_key))  # pass
    r("POST", f"/units/{first}/challenge", challenge_body(chal_qs, attempt_id=replay_key))  # replay
    r("POST", f"/units/{first}/challenge", challenge_body(chal_qs[:2]))  # 422
    r("POST", f"/units/{first}/complete")  # 409
    r("POST", f"/units/{unit_id_of(seeded, 'people-and-family')}/start")  # 403 locked
    r("GET", f"/units/{unit_id_of(seeded, 'people-and-family')}")  # 403 locked
    mutate(seeded, lambda db: [setattr(q, "is_published", False) for q in db.scalars(
        select(Question).where(Question.unit_id == unit_row(db, "introductions").id, Question.is_challenge))])
    intro = unit_id_of(seeded, "introductions")
    r("POST", f"/units/{intro}/start")
    r("POST", f"/units/{intro}/complete")  # unscored unit
    r("POST", f"/units/{intro}/complete")
    r("GET", f"/units/{intro}")
    r("GET", "/progress")
    r("GET", "/vocabulary?limit=100")
    r("GET", "/vocabulary?q=good")
    r("GET", f"/units/{first}/questions")
    r("GET", f"/courses/{course_id}")
    r("GET", "/sections")
    return r


def test_no_response_of_any_new_or_changed_endpoint_contains_a_forbidden_key_at_any_depth(journey):
    assert len(journey.log) >= 35
    assert {r.status_code for *_, r in journey.log} >= {200, 403, 409, 422}
    for method, path, _, response in journey.log:
        leaks = find_leaks(response.json())
        assert not leaks, f"{method} {path} -> {response.status_code} leaks {leaks}"


def test_responses_never_echo_the_solution_or_matching_keys(journey, seeded):
    solution_ids = solution_option_ids(seeded)
    assert len(solution_ids) > 50
    for method, path, request_text, response in journey.log:
        text = response.text
        assert not re.search(r"pair\d", text), (method, path)
        for banned in ('"is_correct"', '"correct_position"', '"match_key"', '"request_hash"', '"explanation_internal"'):
            assert banned not in text, (method, path, banned)
        if "/questions" in path and method == "GET":
            continue  # the question list legitimately lists every option id (it carries no correctness)
        for option_id in solution_ids:
            if option_id in text:
                assert option_id in request_text, f"{method} {path} echoes solution option {option_id} the client never sent"


def test_question_payloads_are_answer_free_and_exactly_allow_listed(journey):
    seen = 0
    for method, path, _, response in journey.log:
        if method == "GET" and path.startswith("/units/") and path.split("?")[0].endswith("/questions") and response.status_code == 200:
            for question in response.json():
                seen += 1
                assert set(question) == {"id", "type", "prompt", "hint", "prompt_image_ref", "prompt_audio_ref", "difficulty",
                                         "is_challenge", "text_language_code", "is_fallback", "options"}
                assert all(set(o) == {"id", "text", "image_ref", "audio_ref", "side"} for o in question["options"])
    assert seen >= 20


CHALLENGE_KEYS = {"attempt_number", "correct_count", "total_count", "percent", "passed", "pass_threshold_percent",
                  "xp_awarded", "next_unit", "results"}


def test_failed_challenge_reveals_no_per_question_result_or_explanation(learner, seeded):
    start(learner, seeded, "greetings")
    qs = questions_of(seeded, "greetings", challenge=True)
    response = challenge(learner, seeded, "greetings", correct_count=2)
    body = response.json()
    assert set(body) == CHALLENGE_KEYS
    assert body["passed"] is False and body["next_unit"] is None and body["xp_awarded"] == 0
    assert (body["correct_count"], body["total_count"], body["pass_threshold_percent"]) == (2, len(qs), 70)
    assert body["results"] is None
    text = response.text
    for q in qs:
        assert str(q.id) not in text
        assert q.explanation not in text
        for option in q.options:
            assert str(option.id) not in text
    assert find_leaks(body) == []


def test_passed_challenge_releases_per_question_result_and_explanation_only(learner, seeded):
    start(learner, seeded, "greetings")
    qs = questions_of(seeded, "greetings", challenge=True)
    body = challenge(learner, seeded, "greetings", correct_count=4).json()
    assert set(body) == CHALLENGE_KEYS and body["passed"] is True and len(body["results"]) == len(qs)
    for item, q in zip(body["results"], qs):
        assert set(item) == {"question_id", "result", "explanation"}
        assert item["question_id"] == str(q.id) and item["result"] in ("correct", "incorrect") and item["explanation"] == q.explanation
    text = json.dumps(body)
    for q in qs:
        for option in q.options:
            assert str(option.id) not in text
    assert find_leaks(body) == []


def test_failed_challenge_replay_is_identical_and_still_hides_results(learner, seeded):
    start(learner, seeded, "greetings")
    unit = unit_id_of(seeded, "greetings")
    qs = questions_of(seeded, "greetings", challenge=True)
    body = challenge_body(qs, correct_count=2)
    first = learner.post(f"/units/{unit}/challenge", json=body)
    replay = learner.post(f"/units/{unit}/challenge", json=body)
    assert first.status_code == replay.status_code == 200
    assert replay.json() == first.json() and replay.json()["results"] is None
    assert all(q.explanation not in replay.text for q in qs)


def test_replay_of_a_failed_attempt_after_a_later_pass_still_hides_results(learner, seeded):
    start(learner, seeded, "greetings")
    unit = unit_id_of(seeded, "greetings")
    qs = questions_of(seeded, "greetings", challenge=True)
    failed_body = challenge_body(qs, correct_count=2)
    failed = learner.post(f"/units/{unit}/challenge", json=failed_body)
    assert learner.post(f"/units/{unit}/challenge", json=challenge_body(qs)).json()["results"] is not None
    replay = learner.post(f"/units/{unit}/challenge", json=failed_body)
    assert replay.json()["results"] is None and replay.json()["passed"] is False
    assert replay.json()["attempt_number"] == failed.json()["attempt_number"] == 1


def test_failed_challenge_results_are_not_available_from_any_other_endpoint(learner, seeded):
    start(learner, seeded, "greetings")
    unit = unit_id_of(seeded, "greetings")
    qs = questions_of(seeded, "greetings", challenge=True)
    assert challenge(learner, seeded, "greetings", correct_count=2).json()["results"] is None
    # Challenge questions cannot be answered one at a time (no immediate per-question feedback)...
    for q in qs:
        response = learner.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)})
        assert response.status_code == 409
        assert q.explanation not in response.text
    # ...and the read endpoints only carry aggregate scores.
    seen = [learner.get("/progress"), learner.get(f"/units/{unit}"), learner.get(f"/units/{unit}/questions"),
            learner.get(f"/units/{unit}/questions?challenge=true"), learner.get("/vocabulary")]
    for response in seen:
        assert response.status_code == 200
        for q in qs:
            assert q.explanation not in response.text
    progress = next(u for c in seen[0].json()["courses"] for u in c["units"] if u["unit_id"] == unit)
    assert progress["last_score"] == {"correct": 2, "total": len(qs), "percent": 40}


def test_practice_answer_response_has_exactly_four_keys_and_no_option_ids(learner, seeded):
    start(learner, seeded, "greetings")
    for q in questions_of(seeded, "greetings", challenge=False):
        for answer in (wrong_answer(q), correct_answer(q)):
            response = learner.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": answer})
            assert set(response.json()) == {"result", "explanation", "xp_awarded", "attempt_number"}
            assert not any(str(o.id) in response.text for o in q.options)


def test_start_complete_progress_and_vocabulary_payloads_have_only_documented_keys(learner, seeded):
    item = start(learner, seeded, "greetings").json()
    assert set(item) == {"unit_id", "slug", "title", "section_id", "section_title", "status", "is_locked", "passed",
                         "attempts_count", "last_score", "challenge_question_count"}
    page = learner.get("/vocabulary").json()
    assert set(page) == {"items", "total", "limit", "offset"}
    assert all(set(i) == {"id", "word", "pronunciation", "audio_ref", "meaning", "meaning_language", "is_fallback", "status", "last_reviewed_at"} for i in page["items"])


# =====================================================================================================
# (16) Errors never expose internals
# =====================================================================================================

LEAKY_WORDS = ("Traceback", "sqlalchemy", "SQLAlchemy", "psycopg", "SELECT", "INSERT", "sqlite", "File \"")


def test_error_bodies_never_contain_stack_traces_sql_or_driver_names(learner, seeded):
    q = questions_of(seeded, "greetings", challenge=False)[0]
    chal_q = questions_of(seeded, "greetings", challenge=True)
    locked = unit_id_of(seeded, "introductions")
    first = unit_id_of(seeded, "greetings")
    responses = [
        learner.post(f"/units/{new_id()}/start"),                                                     # 404
        learner.post(f"/units/{locked}/start"),                                                       # 403
        learner.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)}),  # 409 not started
        learner.post(f"/units/{first}/complete"),                                                     # 409
        learner.post(f"/units/{first}/challenge", json={"attempt_id": "bad"}),                        # 422
        learner.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": {"option_id": "zzz"}}),  # 422
        learner.get(f"/progress?course_id={new_id()}"),                                               # 404
        learner.get("/vocabulary?limit=1000"),                                                        # 422
        learner.get(f"/units/{locked}"),                                                              # 403
        learner.post("/questions/not-a-uuid/answer", json={}),                                        # 422
    ]
    start(learner, seeded, "greetings")
    key = new_id()
    learner.post(f"/questions/{q.id}/answer", json={"submission_id": key, "answer": wrong_answer(q)})
    responses += [
        learner.post(f"/questions/{q.id}/answer", json={"submission_id": key, "answer": correct_answer(q)}),   # 409 key reused
        learner.post(f"/questions/{chal_q[0].id}/answer", json={"submission_id": new_id(), "answer": correct_answer(chal_q[0])}),  # 409
        learner.post(f"/units/{first}/challenge", json=challenge_body(chal_q[:3])),                  # 422
        learner.post(f"/units/{first}/complete"),                                                     # 409
    ]
    client = learner
    client.cookies.clear()
    responses += [client.post(f"/units/{first}/start"), client.get("/progress")]                     # 401
    assert {r.status_code for r in responses} == {401, 403, 404, 409, 422}
    for response in responses:
        for word in LEAKY_WORDS:
            assert word not in response.text, (response.status_code, word, response.text[:200])
        body = response.json()
        if isinstance(body.get("detail"), list):  # FastAPI 422 echoes the client's OWN input; scan only what the server wrote
            body = {"detail": [{k: v for k, v in item.items() if k != "input"} for item in body["detail"]]}
        assert find_leaks(body) == []


# =====================================================================================================
# (17) Transaction consistency
# =====================================================================================================

@pytest.fixture
def crash_client(session_factory, verifier):
    """Like `client` but a server-side exception becomes an HTTP 500 instead of being re-raised in the test."""
    app = create_app()

    def _get_db():
        db = session_factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _get_db
    app.dependency_overrides[get_google_verifier] = lambda: verifier
    with TestClient(app, raise_server_exceptions=False) as test_client:
        yield test_client


def _boom(*_a, **_k):
    raise RuntimeError("simulated failure SELECT secret FROM internals")


def _arm_commit(monkeypatch, error=None, times=1):
    """Make the next `times` Session.commit calls fail (nothing is committed for those calls)."""
    real = Session.commit
    state = {"left": times, "calls": 0}

    def commit(self):
        if state["left"] > 0:
            state["left"] -= 1
            state["calls"] += 1
            raise (error() if error else RuntimeError("simulated commit failure"))
        return real(self)

    monkeypatch.setattr(Session, "commit", commit)
    return state


def test_failure_mid_challenge_leaves_no_partial_rows_and_the_same_key_then_succeeds(crash_client, seeded, monkeypatch):
    onboard(crash_client, unlock_all=False)
    start(crash_client, seeded, "greetings")
    qs = questions_of(seeded, "greetings", challenge=True)
    body = challenge_body(qs)
    unit = unit_id_of(seeded, "greetings")
    before = table_rows(seeded)
    with monkeypatch.context() as m:
        m.setattr(progress_service, "now", _boom)  # raised after the attempt and answer rows were added
        response = crash_client.post(f"/units/{unit}/challenge", json=body)
    assert response.status_code == 500
    assert response.json() == {"detail": "Internal server error"}  # no internals in the body
    assert "SELECT" not in response.text and "simulated" not in response.text
    assert counts(seeded)["challenge_attempts"] == 0 and counts(seeded)["question_answers"] == 0
    assert table_rows(seeded) == before  # progress counters, scores, timestamps and XP all untouched
    assert xp_total(seeded) == 0
    retry = crash_client.post(f"/units/{unit}/challenge", json=body)
    assert retry.status_code == 200
    assert (retry.json()["attempt_number"], retry.json()["passed"], retry.json()["xp_awarded"]) == (1, True, 50)
    assert counts(seeded)["challenge_attempts"] == 1 and counts(seeded)["question_answers"] == 5
    assert progress_units(crash_client)["greetings"]["attempts_count"] == 1


def test_commit_failure_after_rows_were_flushed_rolls_the_whole_challenge_back(crash_client, seeded, monkeypatch):
    onboard(crash_client, unlock_all=False)
    start(crash_client, seeded, "greetings")
    body = challenge_body(questions_of(seeded, "greetings", challenge=True))
    unit = unit_id_of(seeded, "greetings")
    before = table_rows(seeded)
    with monkeypatch.context() as m:
        _arm_commit(m)
        response = crash_client.post(f"/units/{unit}/challenge", json=body)
    assert response.status_code == 500
    assert table_rows(seeded) == before and xp_total(seeded) == 0
    with seeded() as db:
        row = db.scalar(select(UnitProgress))
        assert (row.attempts_count, row.last_correct, row.completed_at, row.passed_at) == (0, None, None, None)
    assert crash_client.post(f"/units/{unit}/challenge", json=body).json()["xp_awarded"] == 50


def test_commit_failure_on_a_practice_answer_stores_nothing_and_retry_gets_the_xp(crash_client, seeded, monkeypatch):
    onboard(crash_client, unlock_all=False)
    start(crash_client, seeded, "greetings")
    q = questions_of(seeded, "greetings", challenge=False)[0]
    request = {"submission_id": new_id(), "answer": correct_answer(q)}
    before = table_rows(seeded)
    with monkeypatch.context() as m:
        _arm_commit(m)
        assert crash_client.post(f"/questions/{q.id}/answer", json=request).status_code == 500
    assert table_rows(seeded) == before and xp_total(seeded) == 0
    retry = crash_client.post(f"/questions/{q.id}/answer", json=request)
    assert retry.status_code == 200 and retry.json() == {"result": "correct", "explanation": q.explanation, "xp_awarded": 10, "attempt_number": 1}
    assert xp_total(seeded) == 10


def test_commit_failure_on_start_leaves_no_progress_or_vocabulary_and_retry_works(crash_client, seeded, monkeypatch):
    onboard(crash_client, unlock_all=False)
    with monkeypatch.context() as m:
        _arm_commit(m)
        assert start(crash_client, seeded, "greetings").status_code == 500
    assert counts(seeded) == EMPTY
    assert start(crash_client, seeded, "greetings").status_code == 200
    assert counts(seeded)["unit_progress"] == 1 and counts(seeded)["user_vocabulary"] == 8


def test_failure_while_starting_after_the_progress_row_was_added_leaves_nothing(crash_client, seeded, monkeypatch):
    onboard(crash_client, unlock_all=False)
    with monkeypatch.context() as m:
        m.setattr(progress_service, "now", _boom)
        assert start(crash_client, seeded, "greetings").status_code == 500
    assert counts(seeded) == EMPTY
    assert start(crash_client, seeded, "greetings").status_code == 200


def test_commit_failure_on_complete_does_not_complete_the_unit(crash_client, seeded, monkeypatch):
    onboard(crash_client, unlock_all=False)
    mutate(seeded, lambda db: [setattr(q, "is_published", False) for q in db.scalars(
        select(Question).where(Question.unit_id == unit_row(db, "greetings").id, Question.is_challenge))])
    start(crash_client, seeded, "greetings")
    unit = unit_id_of(seeded, "greetings")
    with monkeypatch.context() as m:
        _arm_commit(m)
        assert crash_client.post(f"/units/{unit}/complete").status_code == 500
    with seeded() as db:
        row = db.scalar(select(UnitProgress))
        assert row.completed_at is None and row.passed_at is None
    assert progress_units(crash_client)["introductions"]["status"] == "locked"
    assert crash_client.post(f"/units/{unit}/complete").json()["status"] == "completed"


def _integrity_error():
    return IntegrityError("INSERT INTO question_answers ...", {}, Exception("duplicate key"))


def test_a_lost_race_on_a_practice_answer_is_retried_and_stored_exactly_once(client, seeded, monkeypatch):
    onboard(client, unlock_all=False)
    start(client, seeded, "greetings")
    q = questions_of(seeded, "greetings", challenge=False)[0]
    state = None
    with monkeypatch.context() as m:
        state = _arm_commit(m, _integrity_error)
        response = client.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)})
    assert state["calls"] == 1
    assert response.status_code == 200 and response.json()["xp_awarded"] == 10 and response.json()["attempt_number"] == 1
    assert count(seeded, QuestionAnswer) == 1 and xp_total(seeded) == 10


def test_a_lost_race_on_a_challenge_is_retried_and_stored_exactly_once(client, seeded, monkeypatch):
    onboard(client, unlock_all=False)
    start(client, seeded, "greetings")
    with monkeypatch.context() as m:
        _arm_commit(m, _integrity_error)
        response = challenge(client, seeded, "greetings")
    assert response.status_code == 200 and response.json()["xp_awarded"] == 50 and response.json()["attempt_number"] == 1
    assert count(seeded, ChallengeAttempt) == 1 and count(seeded, QuestionAnswer) == 5 and xp_total(seeded) == 50


def test_persistent_conflicts_end_in_409_without_partial_rows(client, seeded, monkeypatch):
    onboard(client, unlock_all=False)
    start(client, seeded, "greetings")
    q = questions_of(seeded, "greetings", challenge=False)[0]
    before = table_rows(seeded)
    with monkeypatch.context() as m:
        _arm_commit(m, _integrity_error, times=50)
        practice = client.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)})
        chal = challenge(client, seeded, "greetings")
    assert practice.status_code == 409 and chal.status_code == 409
    assert table_rows(seeded) == before


# =====================================================================================================
# (18) GET endpoints are read-only
# =====================================================================================================

def _get_all(client, seeded, include_locked=True):
    first = unit_id_of(seeded, "greetings")
    course_id = client.get("/courses").json()[0]["id"]
    section_id = client.get("/sections").json()[0]["id"]
    paths = [
        "/progress", f"/progress?course_id={course_id}", "/vocabulary", "/vocabulary?q=a&limit=5&offset=1",
        f"/units/{first}", f"/units/{first}/questions", f"/units/{first}/questions?challenge=true",
        "/courses", f"/courses/{course_id}", "/sections", f"/sections/{section_id}",
    ]
    if include_locked:
        locked = unit_id_of(seeded, "introductions")
        paths += [f"/units/{locked}", f"/units/{locked}/questions"]
    return [client.get(p) for p in paths]


def test_gets_never_create_any_row_for_a_brand_new_learner(learner, seeded):
    responses = _get_all(learner, seeded)
    assert all(r.status_code in (200, 403) for r in responses)
    assert counts(seeded) == EMPTY
    assert table_rows(seeded) == {m.__tablename__: [] for m in NEW_TABLES}


def test_gets_do_not_change_any_existing_row_of_a_learner_in_progress(learner, seeded):
    pass_unit(learner, seeded, "greetings")
    start(learner, seeded, "introductions")
    q = questions_of(seeded, "greetings", challenge=False)[0]
    learner.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)})
    before = table_rows(seeded)
    for _ in range(2):
        responses = _get_all(learner, seeded)
        assert all(r.status_code in (200, 403) for r in responses)
    assert table_rows(seeded) == before


def test_gets_by_a_second_learner_do_not_create_rows_for_them(client, seeded):
    onboard(client, "alice-token", unlock_all=False)
    pass_unit(client, seeded, "greetings")
    before = table_rows(seeded)
    onboard(client, "bob-token", unlock_all=False)
    _get_all(client, seeded)
    assert table_rows(seeded) == before
