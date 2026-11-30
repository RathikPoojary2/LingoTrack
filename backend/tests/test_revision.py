"""Feature 07 tests: vocabulary mastery, GET /revision, GET /vocabulary status, dashboard revision block, migration 0006.

MOCKED: in-memory SQLite (foreign keys enforced) and a fake Google verifier. The window-function SQL and migration 0006 are
checked separately on a throwaway local PostgreSQL (not Neon). Rows with chosen timestamps are inserted directly so time-based
rules are deterministic; everything else goes through the real API.

Seed facts used below (Greetings, learner A1 -> de): published practice questions in order are
  P1 "Danke" (word Danke) | P2 "Auf Wiedersehen" | P3 matching (Hallo, Danke, Tschüss, Bitte) | P4 drag-drop (Guten Morgen).
"Guten Tag" and "Guten Abend" are only reachable through unpublished DRAFT questions.
"""
import io
import json
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from alembic import command
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

import app.services.dashboard as dashboard_module
import app.services.revision as revision_module
from app.db.base import Base
from app.models.course import Course, Section, Unit
from app.models.progress import ChallengeAttempt, QuestionAnswer, UnitProgress, UserVocabulary
from app.models.question import Question, QuestionOption, QuestionVocabulary
from app.models.vocabulary import Vocabulary, VocabularyTranslation
from app.seed.content import seed_content
from app.seed.content_data import UNITS
from app.services import mastery
from app.services.mastery import LEARNING, MASTERED, NEEDS_REVIEW, classify
from tests.content_fixtures import client, login, onboard, seeded, session_factory, verifier  # noqa: F401
from tests.progress_helpers import correct_answer, new_id, questions_of, unit_id_of, wrong_answer
from tests.test_progress_core import _config
from tests.test_progress_security import challenge, find_leaks, pass_unit, start, user_id_of

NOW = datetime(2026, 3, 15, 12, 0, tzinfo=timezone.utc)
MIN = timedelta(minutes=1)
DAY = timedelta(days=1)
T, F = True, False


@pytest.fixture
def learner(client, seeded):
    onboard(client, unlock_all=False)
    return client


@pytest.fixture
def started(learner, seeded):
    """Greetings started: its 8 words are encountered."""
    assert start(learner, seeded, "greetings").status_code == 200
    return learner


@pytest.fixture
def clock(monkeypatch):
    monkeypatch.setattr(revision_module, "utc_now", lambda: NOW)
    monkeypatch.setattr(dashboard_module, "utc_now", lambda: NOW)
    return NOW


def practice(seeded, slug="greetings"):
    """Greetings: exactly the four original practice questions P1-P4 (see the module docstring). Other units: all."""
    questions = questions_of(seeded, slug, challenge=False)
    return questions[:4] if slug == "greetings" else questions


def extras(seeded):
    """The two reviewed, published Greetings questions for 'Guten Tag' and 'Guten Abend' (seed positions 11 and 12)."""
    return questions_of(seeded, "greetings", challenge=False)[4:]


def uid(seeded, sub="google-sub-alice"):
    return user_id_of(seeded, sub)


def word_id(seeded, text):
    with seeded() as db:
        return db.scalar(select(Vocabulary.id).where(Vocabulary.word == text))


def answer(client, question, ok=True):
    response = client.post(f"/questions/{question.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(question) if ok else wrong_answer(question)})
    assert response.status_code == 200, response.text
    return response.json()


def put_answer(seeded, user_id, question, when, *, ok=True, xp=0):
    """Insert a stored practice answer at a chosen time."""
    with seeded() as db:
        last = db.scalar(select(func.max(QuestionAnswer.attempt_number)).where(QuestionAnswer.user_id == user_id, QuestionAnswer.question_id == question.id))
        db.add(QuestionAnswer(user_id=user_id, question_id=question.id, submission_id=uuid.uuid4(), attempt_number=(last or 0) + 1,
                              answer={"option_id": "x"}, is_correct=ok, xp_awarded=xp, request_hash="h", created_at=when))
        db.commit()


def statuses(client, **params):
    page = client.get("/vocabulary", params={"limit": 100, **params}).json()
    return {i["word"]: i["status"] for i in page["items"]}


def revision(client, limit=None):
    response = client.get("/revision", params={} if limit is None else {"limit": limit})
    assert response.status_code == 200, response.text
    return response.json()


def mutate(seeded, fn):
    with seeded() as db:
        fn(db)
        db.commit()


# =====================================================================================================
# The mastery rule itself (pure)
# =====================================================================================================

@pytest.mark.parametrize("newest_first, expected", [
    ([], LEARNING),                                  # no history
    ([T], LEARNING), ([T, T], LEARNING),             # insufficient history for mastery
    ([F], NEEDS_REVIEW), ([F, T, T, T, T], NEEDS_REVIEW),   # newest answer wrong
    ([T, F, F], NEEDS_REVIEW), ([T, T, T, F, F], NEEDS_REVIEW),  # two wrong in the window
    ([T, T, T], MASTERED), ([T, T, T, T, T], MASTERED),
    ([T, T, T, F, T], MASTERED),                     # exactly one wrong in the window is allowed
    ([T, T, F], LEARNING), ([T, F, T, T, T], LEARNING), ([T, T, F, T, T], LEARNING),  # latest 3 not all correct
    ([T, T, T, T, T, F, F, F], MASTERED),            # mistakes older than the window are ignored
    ([T, T, T, F, F, F, F], NEEDS_REVIEW),
    ([T, F], LEARNING),                              # recovered once: not needs-review, not mastered
])
def test_classify(newest_first, expected):
    assert classify(newest_first) == expected


# =====================================================================================================
# Users with no / insufficient history
# =====================================================================================================

def test_access_rules(client, seeded):
    assert client.get("/revision").status_code == 401
    login(client)
    response = client.get("/revision")
    assert response.status_code == 403 and response.json()["detail"] == "Onboarding required"


def test_learner_with_nothing_encountered_has_an_empty_revision_and_vocabulary(learner, seeded):
    body = revision(learner)
    assert body == {"summary": {"needs_review": 0, "learning": 0, "mastered": 0, "total_words": 0, "due_count": 0}, "words": [], "questions": []}
    assert learner.get("/vocabulary").json()["items"] == []
    assert learner.get("/dashboard").json()["revision"] == {"due_count": 0, "needs_review_count": 0}


def test_encountered_words_without_answers_are_learning_and_only_reachable_ones_are_revisable(started, seeded):
    body = revision(started)
    assert body["summary"] == {"needs_review": 0, "learning": 8, "mastered": 0, "total_words": 8, "due_count": 8}
    assert {w["word"] for w in body["words"]} == {"Danke", "Auf Wiedersehen", "Hallo", "Tschüss", "Bitte", "Guten Morgen", "Guten Tag", "Guten Abend"}
    assert all(w["status"] == "learning" and w["last_reviewed_at"] is None for w in body["words"])
    assert set(statuses(started).values()) == {"learning"} and len(statuses(started)) == 8
    assert 0 < len(body["questions"]) <= len(body["words"])


def test_one_correct_answer_is_insufficient_for_mastery(started, seeded):
    p2 = practice(seeded)[1]
    answer(started, p2, True)
    assert statuses(started)["Auf Wiedersehen"] == LEARNING
    item = next(i for i in started.get("/vocabulary", params={"q": "Wieder"}).json()["items"])
    assert item["last_reviewed_at"] is not None


# =====================================================================================================
# Status transitions and repeated answers
# =====================================================================================================

def test_status_transitions_through_the_api(started, seeded):
    p2 = practice(seeded)[1]  # single-word question for "Auf Wiedersehen"
    seen = []
    for ok in (F, T, T, T):
        answer(started, p2, ok)
        seen.append(statuses(started)["Auf Wiedersehen"])
    assert seen == [NEEDS_REVIEW, LEARNING, LEARNING, MASTERED]
    answer(started, p2, F)
    assert statuses(started)["Auf Wiedersehen"] == NEEDS_REVIEW  # one new mistake undoes mastery immediately
    assert revision(started)["summary"]["needs_review"] == 1


def test_repeating_the_same_submission_does_not_count_twice(started, seeded):
    p2 = practice(seeded)[1]
    body = {"submission_id": new_id(), "answer": wrong_answer(p2)}
    assert started.post(f"/questions/{p2.id}/answer", json=body).status_code == 200
    for _ in range(3):
        started.post(f"/questions/{p2.id}/answer", json=body)  # identical replay
    with seeded() as db:
        assert db.scalar(select(func.count()).select_from(QuestionAnswer)) == 1
    started_answer = {"submission_id": new_id(), "answer": correct_answer(p2)}
    started.post(f"/questions/{p2.id}/answer", json=started_answer)
    for _ in range(3):
        started.post(f"/questions/{p2.id}/answer", json=started_answer)
    assert statuses(started)["Auf Wiedersehen"] == LEARNING  # wrong then right: [T, F], not mastered by replays


def test_repeated_correct_answers_to_one_question_can_reach_mastered_but_earn_no_extra_xp(started, seeded):
    """Documented limit (spec section 5): retries are unlimited, so mastery is advisory and rewards nothing."""
    p2 = practice(seeded)[1]
    results = [answer(started, p2, True) for _ in range(3)]
    assert [r["xp_awarded"] for r in results] == [10, 0, 0]
    assert statuses(started)["Auf Wiedersehen"] == MASTERED


def test_only_the_latest_five_answers_matter(started, seeded, clock):
    user, p2 = uid(seeded), practice(seeded)[1]
    for n, ok in enumerate([F, F, F, T, T, T, T, T]):  # oldest first: three old mistakes, then five correct
        put_answer(seeded, user, p2, NOW - (20 - n) * MIN, ok=ok)
    assert statuses(started)["Auf Wiedersehen"] == MASTERED


# =====================================================================================================
# Matching (multi-word) questions
# =====================================================================================================

def test_a_wrong_matching_answer_marks_every_linked_word(started, seeded):
    answer(started, practice(seeded)[2], False)
    marked = {w for w, s in statuses(started).items() if s == NEEDS_REVIEW}
    assert marked == {"Hallo", "Danke", "Tschüss", "Bitte"}
    assert statuses(started)["Guten Morgen"] == LEARNING


def test_a_correct_matching_answer_counts_for_all_four_words(started, seeded):
    answer(started, practice(seeded)[2], True)
    with seeded() as db:
        states = mastery.word_states(db, db.get(__import__("app.models.user", fromlist=["User"]).User, uid(seeded)))
    reviewed = {w for w, s in statuses(started).items()}
    assert reviewed  # sanity
    last = {s.word_id: s.last_reviewed_at for s in states.values()}
    for word in ("Hallo", "Danke", "Tschüss", "Bitte"):
        assert last[word_id(seeded, word)] is not None
    assert last[word_id(seeded, "Guten Morgen")] is None


# =====================================================================================================
# Challenge answers can never affect mastery
# =====================================================================================================

def _link_challenge_question(seeded, word="Danke"):
    """An admin-style link from a challenge question to a word: even then it must not count."""
    challenge_q = questions_of(seeded, "greetings", challenge=True)[0]
    mutate(seeded, lambda db: db.add(QuestionVocabulary(question_id=challenge_q.id, vocabulary_id=word_id(seeded, word))))
    return challenge_q


def snapshot(client):
    """Everything mastery drives. The server shuffles option order on purpose, so options are sorted for comparison."""
    body = revision(client)
    for question in body["questions"]:
        question["options"].sort(key=lambda o: o["id"])
    return json.dumps([body, client.get("/vocabulary", params={"limit": 100}).json(), client.get("/dashboard").json()["revision"]], sort_keys=True)


def test_failed_and_passed_challenges_change_nothing_about_mastery(started, seeded):
    _link_challenge_question(seeded)
    before = snapshot(started)
    failed = challenge(started, seeded, "greetings", correct_count=0)
    assert failed.status_code == 200 and failed.json()["passed"] is False
    assert snapshot(started) == before  # a failed attempt reveals nothing through mastery
    passed = challenge(started, seeded, "greetings")
    assert passed.json()["passed"] is True
    assert snapshot(started) == before


def test_a_challenge_flagged_question_with_a_practice_style_answer_row_is_still_ignored(started, seeded, clock):
    challenge_q = _link_challenge_question(seeded)
    put_answer(seeded, uid(seeded), challenge_q, NOW - MIN, ok=False)  # submission_id set, but the question is a challenge question
    assert statuses(started)["Danke"] == LEARNING
    assert all(q["id"] != str(challenge_q.id) for q in revision(started)["questions"])


def test_challenge_answer_rows_do_not_count_even_when_their_question_is_later_made_practice(started, seeded, clock):
    """Rows stored by a challenge attempt carry no submission_id, so they never count."""
    challenge_q = _link_challenge_question(seeded)
    challenge(started, seeded, "greetings", correct_count=0)
    mutate(seeded, lambda db: setattr(db.get(Question, challenge_q.id), "is_challenge", False))
    assert statuses(started)["Danke"] == LEARNING


# =====================================================================================================
# Ranking, cooldown and avoiding repeated questions
# =====================================================================================================

def test_ranking_order_and_cooldown(started, seeded, clock):
    user, (p1, p2, p3, p4) = uid(seeded), practice(seeded)
    put_answer(seeded, user, p1, NOW - 3 * DAY, ok=False)       # Danke: two mistakes
    put_answer(seeded, user, p1, NOW - 2 * DAY, ok=False)
    put_answer(seeded, user, p2, NOW - DAY, ok=False)            # Auf Wiedersehen: one mistake
    put_answer(seeded, user, p4, NOW - 5 * MIN, ok=True)         # Guten Morgen: correct 5 minutes ago (cooling down)
    words = [w["word"] for w in revision(started)["words"]]
    assert words == ["Danke", "Auf Wiedersehen", "Bitte", "Guten Abend", "Guten Tag", "Hallo", "Tschüss", "Guten Morgen"]
    assert [w["status"] for w in revision(started)["words"]][:2] == ["needs_review", "needs_review"]


def test_after_the_cooldown_a_reviewed_word_outranks_never_reviewed_ones(started, seeded, monkeypatch, clock):
    user, p4 = uid(seeded), practice(seeded)[3]
    put_answer(seeded, user, p4, NOW - 5 * MIN, ok=True)
    monkeypatch.setattr(revision_module, "utc_now", lambda: NOW + 20 * MIN)
    assert [w["word"] for w in revision(started)["words"]][0] == "Guten Morgen"


def test_priorities_update_after_each_answer(started, seeded):
    first = [w["word"] for w in revision(started)["words"]]
    assert first[0] == "Auf Wiedersehen"  # nothing answered yet: alphabetical among never-reviewed words
    answer(started, practice(seeded)[3], False)  # a mistake on Guten Morgen
    after = revision(started)["words"]
    assert after[0]["word"] == "Guten Morgen" and after[0]["status"] == "needs_review"


def test_question_rotation_serves_the_least_recently_answered_question(started, seeded, clock):
    """Danke is exercised by P1 and by the matching question P3."""
    user, (p1, p2, p3, p4) = uid(seeded), practice(seeded)
    for q in (p2, p4):  # master the other single-word questions' words so they stay out of the way
        for n in range(3):
            put_answer(seeded, user, q, NOW - (40 - n) * DAY, ok=True)
    put_answer(seeded, user, p1, NOW - 2 * DAY, ok=False)          # Danke needs review
    chosen = [q["id"] for q in revision(started, limit=1)["questions"]]
    assert chosen == [str(p3.id)]                                  # P3 never answered: served before P1
    put_answer(seeded, user, p3, NOW - DAY, ok=False)
    assert [q["id"] for q in revision(started, limit=1)["questions"]] == [str(p1.id)]  # now P1 is the older answer
    put_answer(seeded, user, p1, NOW - MIN, ok=False)
    assert [q["id"] for q in revision(started, limit=1)["questions"]] == [str(p3.id)]


def test_questions_are_unique_and_never_exceed_words_or_the_limit(started, seeded):
    body = revision(started)
    ids = [q["id"] for q in body["questions"]]
    assert len(ids) == len(set(ids)) <= len(body["words"])
    small = revision(started, limit=2)
    assert len(small["words"]) == 2 and len(small["questions"]) <= 2
    assert small["summary"]["due_count"] == body["summary"]["due_count"]  # limit never changes the counts


@pytest.mark.parametrize("bad", [0, -1, 21, "x"])
def test_limit_is_validated(started, bad):
    assert started.get("/revision", params={"limit": bad}).status_code == 422


def test_a_word_covered_by_an_already_chosen_multi_word_question_does_not_add_another_question(started, seeded, clock):
    user, (p1, p2, p3, p4) = uid(seeded), practice(seeded)
    mutate(seeded, lambda db: db.execute(QuestionVocabulary.__table__.delete().where(QuestionVocabulary.question_id == p1.id)))
    for q in (p2, p4, *extras(seeded)):  # master every other word so only the matching words remain due
        for n in range(3):
            put_answer(seeded, user, q, NOW - (40 - n) * DAY, ok=True)
    body = revision(started)
    assert [q["id"] for q in body["questions"]] == [str(p3.id)]  # one matching question covers Hallo, Danke, Tschüss, Bitte
    assert {w["word"] for w in body["words"]} == {"Hallo", "Danke", "Tschüss", "Bitte"}


# =====================================================================================================
# Language isolation, locked and unpublished content
# =====================================================================================================

def _spanish_unit_with_word(seeded, learner_id):
    with seeded() as db:
        course = Course(slug="es-a1", language_code="es", level="A1", title="Spanish", is_published=True)
        section = Section(slug="es-s", title="s", sort_order=1, is_published=True)
        unit = Unit(slug="es-1", title="es-1", sort_order=1, is_published=True)
        section.units.append(unit)
        course.sections.append(section)
        db.add(course)
        db.flush()
        word = Vocabulary(unit_id=unit.id, word="hola", sort_order=1)
        db.add(word)
        db.flush()
        db.add(VocabularyTranslation(vocabulary_id=word.id, language_code="en", meaning="hello"))
        question = Question(unit_id=unit.id, type="multiple_choice", prompt="hola?", sort_order=1, is_published=True,
                            options=[QuestionOption(text="hello", is_correct=True), QuestionOption(text="bye")])
        db.add(question)
        db.flush()
        db.add(QuestionVocabulary(question_id=question.id, vocabulary_id=word.id))
        db.add(UserVocabulary(user_id=learner_id, vocabulary_id=word.id))
        db.commit()


def test_another_language_never_appears(started, seeded):
    _spanish_unit_with_word(seeded, uid(seeded))
    body = revision(started)
    assert body["summary"]["total_words"] == 8 and body["summary"]["due_count"] == 8
    assert "hola" not in json.dumps(body) and "hola" not in statuses(started)


def test_words_of_a_locked_unit_are_not_revisable(started, seeded):
    ids = [w for w in _words_of(seeded, "introductions")]
    mutate(seeded, lambda db: [db.add(UserVocabulary(user_id=uid(seeded), vocabulary_id=w)) for w in ids])  # encountered, yet unit 2 is still locked
    body = revision(started)
    assert body["summary"]["total_words"] == 16 and body["summary"]["due_count"] == 8
    locked_question_ids = {str(q.id) for q in practice(seeded, "introductions")}
    assert not locked_question_ids & {q["id"] for q in body["questions"]}
    assert not {"ich", "heißen"} & {w["word"] for w in body["words"]}
    assert statuses(started)["ich"] == LEARNING  # still shown in the vocabulary list


def _words_of(seeded, slug):
    with seeded() as db:
        return list(db.scalars(select(Vocabulary.id).join(Unit, Unit.id == Vocabulary.unit_id).where(Unit.slug == slug)))


def test_unpublished_questions_are_not_offered_and_their_old_answers_stop_counting(started, seeded):
    p2 = practice(seeded)[1]
    answer(started, p2, False)
    assert statuses(started)["Auf Wiedersehen"] == NEEDS_REVIEW
    mutate(seeded, lambda db: setattr(db.get(Question, p2.id), "is_published", False))
    assert statuses(started)["Auf Wiedersehen"] == LEARNING
    body = revision(started)
    assert "Auf Wiedersehen" not in {w["word"] for w in body["words"]} and str(p2.id) not in {q["id"] for q in body["questions"]}
    mutate(seeded, lambda db: setattr(db.get(Question, p2.id), "is_published", True))
    assert statuses(started)["Auf Wiedersehen"] == NEEDS_REVIEW  # history was kept, not deleted


def test_unpublished_unit_content_disappears_from_revision_and_vocabulary(started, seeded):
    answer(started, practice(seeded)[1], False)
    mutate(seeded, lambda db: setattr(db.scalar(select(Unit).where(Unit.slug == "greetings")), "is_published", False))
    assert revision(started)["summary"]["total_words"] == 0 and statuses(started) == {}


def test_unpublishing_a_question_removes_its_word_from_revision_and_republishing_restores_it(started, seeded):
    guten_tag = extras(seeded)[0]  # the reviewed "Guten Tag" question
    assert "Guten Tag" in {w["word"] for w in revision(started)["words"]}
    mutate(seeded, lambda db: setattr(db.get(Question, guten_tag.id), "is_published", False))
    body = revision(started)
    assert "Guten Tag" not in {w["word"] for w in body["words"]} and body["summary"]["due_count"] == 7
    assert statuses(started)["Guten Tag"] == LEARNING  # still in the vocabulary list, just not revisable
    mutate(seeded, lambda db: setattr(db.get(Question, guten_tag.id), "is_published", True))
    assert revision(started)["summary"]["due_count"] == 8
    assert answer(started, guten_tag, True)["result"] == "correct" and statuses(started)["Guten Tag"] == LEARNING


# =====================================================================================================
# GET /vocabulary status + filter, dashboard block, isolation, read-only
# =====================================================================================================

def test_vocabulary_status_filter_search_paging_and_validation(started, seeded):
    answer(started, practice(seeded)[1], False)                       # Auf Wiedersehen -> needs_review
    for _ in range(3):
        answer(started, practice(seeded)[3], True)                    # Guten Morgen -> mastered
    page = started.get("/vocabulary", params={"status": "needs_review"}).json()
    assert [i["word"] for i in page["items"]] == ["Auf Wiedersehen"] and page["total"] == 1
    assert [i["word"] for i in started.get("/vocabulary", params={"status": "mastered"}).json()["items"]] == ["Guten Morgen"]
    learning = started.get("/vocabulary", params={"status": "learning", "limit": 2, "offset": 1}).json()
    assert learning["total"] == 6 and len(learning["items"]) == 2 and learning["limit"] == 2 and learning["offset"] == 1
    assert [i["word"] for i in learning["items"]] == sorted((i["word"] for i in learning["items"]), key=str.lower)
    assert started.get("/vocabulary", params={"status": "mastered", "q": "zzz"}).json()["total"] == 0
    assert started.get("/vocabulary", params={"status": "bogus"}).status_code == 422
    everything = started.get("/vocabulary", params={"limit": 100}).json()
    assert everything["total"] == 8 and {i["status"] for i in everything["items"]} == {"needs_review", "mastered", "learning"}


def test_dashboard_revision_block_matches_the_revision_summary(started, seeded):
    assert started.get("/dashboard").json()["revision"] == {"due_count": 8, "needs_review_count": 0}
    answer(started, practice(seeded)[1], False)
    block = started.get("/dashboard").json()["revision"]
    summary = revision(started)["summary"]
    assert block == {"due_count": summary["due_count"], "needs_review_count": 1}
    for _ in range(3):
        answer(started, practice(seeded)[3], True)
    assert started.get("/dashboard").json()["revision"]["due_count"] == 7  # a mastered word is no longer due


def test_learners_do_not_share_mastery(client, seeded):
    onboard(client, "alice-token", unlock_all=False)
    start(client, seeded, "greetings")
    answer(client, practice(seeded)[1], False)
    assert statuses(client)["Auf Wiedersehen"] == NEEDS_REVIEW
    onboard(client, "bob-token", unlock_all=False)
    assert revision(client)["summary"]["total_words"] == 0 and statuses(client) == {}
    start(client, seeded, "greetings")
    assert statuses(client)["Auf Wiedersehen"] == LEARNING and revision(client)["summary"]["needs_review"] == 0


def test_revision_vocabulary_and_dashboard_never_write(started, seeded):
    def counts():
        with seeded() as db:
            return [db.scalar(select(func.count()).select_from(m)) for m in (QuestionAnswer, ChallengeAttempt, UnitProgress, UserVocabulary, QuestionVocabulary)]

    before = counts()
    for _ in range(3):
        revision(started)
        started.get("/vocabulary", params={"status": "learning"})
        started.get("/dashboard")
    assert counts() == before


# =====================================================================================================
# No answer keys
# =====================================================================================================

def test_revision_payloads_have_only_allow_listed_fields_and_no_answer_data(started, seeded):
    answer(started, practice(seeded)[1], False)
    responses = [started.get("/revision"), started.get("/revision", params={"limit": 20}), started.get("/vocabulary", params={"status": "needs_review"}), started.get("/dashboard")]
    all_questions = [q for u in ("greetings", "introductions", "people-and-family") for q in questions_of(seeded, u)]
    correct_option_ids = {str(o.id) for q in all_questions for o in q.options if o.is_correct or o.correct_position is not None or o.match_key}
    explanations = {q.explanation for q in all_questions if q.explanation}
    for response in responses:
        assert response.status_code == 200
        assert find_leaks(response.json()) == []
        assert not any(e in response.text for e in explanations)
    body = revision(started)
    assert set(body) == {"summary", "words", "questions"}
    assert all(set(w) == {"id", "word", "status", "last_reviewed_at"} for w in body["words"])  # no meanings next to the questions
    meanings = {"Thank you", "Goodbye", "Hello", "Bye", "Good morning"}
    assert not any(m in json.dumps(body["words"]) for m in meanings)
    for q in body["questions"]:
        assert set(q) == {"id", "type", "prompt", "hint", "prompt_image_ref", "prompt_audio_ref", "difficulty", "is_challenge", "text_language_code", "is_fallback", "options"}
        assert q["is_challenge"] is False
        assert all(set(o) == {"id", "text", "image_ref", "audio_ref", "side"} for o in q["options"])
    # same shape as the unit's own question list
    unit_list = started.get(f"/units/{unit_id_of(seeded, 'greetings')}/questions").json()
    assert set(body["questions"][0]) == set(unit_list[0])
    # the order of options does not reveal the answer: option ids in a revision question are the same ids the unit list shows
    assert not correct_option_ids & {k for k in body.keys()}


# =====================================================================================================
# Seed: links and drafts
# =====================================================================================================

def _seed_counts(factory):
    with factory() as db:
        return {m.__tablename__: db.scalar(select(func.count()).select_from(m)) for m in (Question, Vocabulary, QuestionVocabulary)}


def test_seed_links_every_word_and_every_published_practice_question(seeded):
    expected_links = sum(len(q.words) for u in UNITS for q in u.questions)
    assert _seed_counts(seeded)["question_vocabulary"] == expected_links > 0
    with seeded() as db:
        published_practice = list(db.scalars(select(Question).where(Question.is_published, Question.is_challenge.is_(False))))
        linked = {r for (r,) in db.execute(select(QuestionVocabulary.question_id))}
        assert published_practice and all(q.id in linked for q in published_practice)
        words = set(db.scalars(select(Vocabulary.id)))
        assert words == {r for (r,) in db.execute(select(QuestionVocabulary.vocabulary_id))}  # every word has a question (published or draft)


def test_seed_links_are_idempotent_and_never_remove_admin_links(seeded):
    before = _seed_counts(seeded)
    extra = None
    with seeded() as db:
        q = db.scalar(select(Question).where(Question.sort_order == 1))
        w = db.scalar(select(Vocabulary.id).where(Vocabulary.word == "Hallo"))
        extra = (q.id, w)
        db.add(QuestionVocabulary(question_id=q.id, vocabulary_id=w))
        db.commit()
    with seeded() as db:
        summary = seed_content(db)
        db.commit()
    assert not [k for k in summary if k.endswith(".created") or k.endswith(".updated")], summary
    with seeded() as db:
        assert db.get(QuestionVocabulary, extra) is not None
        assert db.scalar(select(func.count()).select_from(QuestionVocabulary)) == before["question_vocabulary"] + 1


def test_seed_rejects_a_question_linked_to_an_unknown_word(monkeypatch):
    from dataclasses import replace
    import app.seed.content as seed_module

    bad_unit = replace(UNITS[0], questions=(replace(UNITS[0].questions[0], words=("Nicht-ein-Wort",)),))
    monkeypatch.setattr(seed_module, "UNITS", (bad_unit,))
    with pytest.raises(seed_module.SeedError):
        seed_module.validate_all_content()


# =====================================================================================================
# Constraints and migration 0006
# =====================================================================================================

def test_link_table_rejects_duplicates_and_cascades_with_content(seeded):
    with seeded() as db:
        q = db.scalar(select(Question).join(QuestionVocabulary, QuestionVocabulary.question_id == Question.id))
        link = db.scalar(select(QuestionVocabulary).where(QuestionVocabulary.question_id == q.id))
        db.add(QuestionVocabulary(question_id=link.question_id, vocabulary_id=link.vocabulary_id))
        with pytest.raises(IntegrityError):
            db.flush()
        db.rollback()
        db.add(QuestionVocabulary(question_id=uuid.uuid4(), vocabulary_id=link.vocabulary_id))
        with pytest.raises(IntegrityError):
            db.flush()  # foreign key to questions is enforced
        db.rollback()
    with seeded() as db:
        q = db.scalar(select(Question).join(QuestionVocabulary, QuestionVocabulary.question_id == Question.id))
        qid = q.id
        db.delete(q)
        db.commit()
        assert db.scalar(select(func.count()).select_from(QuestionVocabulary).where(QuestionVocabulary.question_id == qid)) == 0


def test_0006_sql_is_additive():
    buffer = io.StringIO()
    command.upgrade(_config(buffer), "0005:0006", sql=True)
    statements = [l.strip() for l in buffer.getvalue().splitlines() if l.strip() and not l.strip().startswith("--")]
    sql = "\n".join(statements)
    assert "CREATE TABLE question_vocabulary" in sql and "ON DELETE CASCADE" in sql and "PRIMARY KEY (question_id, vocabulary_id)" in sql
    assert "CREATE INDEX ix_question_vocabulary_vocabulary_id ON question_vocabulary (vocabulary_id)" in sql
    assert not [s for s in statements if s.startswith(("DROP", "DELETE", "TRUNCATE", "INSERT", "ALTER"))]
    assert sql.count("CREATE TABLE") == 1


def test_0006_downgrade_only_drops_its_own_table():
    buffer = io.StringIO()
    command.downgrade(_config(buffer), "0006:0005", sql=True)
    sql = buffer.getvalue()
    assert "DROP TABLE question_vocabulary" in sql and sql.count("DROP TABLE") == 1


def test_model_and_migration_agree_on_the_link_table():
    import re
    from sqlalchemy.dialects import postgresql
    from sqlalchemy.schema import CreateTable

    buffer = io.StringIO()
    command.upgrade(_config(buffer), "0005:0006", sql=True)
    migration = set(re.findall(r"CONSTRAINT (\w+)", buffer.getvalue())) | set(re.findall(r"CREATE (?:UNIQUE )?INDEX (\w+)", buffer.getvalue()))
    table = Base.metadata.tables["question_vocabulary"]
    model = set(re.findall(r"CONSTRAINT (\w+)", str(CreateTable(table).compile(dialect=postgresql.dialect())))) | {ix.name for ix in table.indexes}
    assert model == migration, model ^ migration
