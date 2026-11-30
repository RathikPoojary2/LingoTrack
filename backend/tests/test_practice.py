"""Feature 08 tests: GET /practice and GET /practice/{category}.

MOCKED: in-memory SQLite and a fake Google verifier. Practice is read-only and adds no SQL beyond patterns already used
by Features 05-07, so no PostgreSQL-specific check was needed. Timestamps for ordering tests are inserted directly.

Seed facts (Greetings started, learner A1 -> de): published practice questions in sort order are
  P1 multiple_choice | P2 multiple_choice | P3 matching | P4 drag_drop | G5 "Guten Tag" mc | G6 "Guten Abend" mc
so vocabulary = [P1, P2, P3, G5, G6], translation = [P4], grammar = [] (Greetings has no fill_blank practice question;
the grammar questions live in Introductions and People and Family), mixed = 6.
"""
import json
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import func, select

from app.models.course import Course, Section, Unit
from app.models.progress import ChallengeAttempt, QuestionAnswer, UnitProgress, UserVocabulary
from app.models.question import Question, QuestionOption, QuestionVocabulary
from app.models.vocabulary import Vocabulary
from app.services import practice
from tests.content_fixtures import client, login, onboard, seeded, session_factory, verifier  # noqa: F401
from tests.progress_helpers import correct_answer, new_id, questions_of, unit_id_of, wrong_answer
from tests.test_progress_security import find_leaks, pass_unit, start
from tests.test_revision import answer, mutate, put_answer, revision, statuses, uid

NOW = datetime(2026, 3, 15, 12, 0, tzinfo=timezone.utc)
DAY = timedelta(days=1)


@pytest.fixture
def learner(client, seeded):
    onboard(client, unlock_all=False)
    return client


@pytest.fixture
def started(learner, seeded):
    assert start(learner, seeded, "greetings").status_code == 200
    return learner


def base(seeded):
    """P1..P4: the four original Greetings practice questions."""
    return questions_of(seeded, "greetings", challenge=False)[:4]


def extras(seeded):
    """G5, G6: the reviewed 'Guten Tag' and 'Guten Abend' questions (seed positions 11 and 12)."""
    return questions_of(seeded, "greetings", challenge=False)[4:]


def listing(client):
    response = client.get("/practice")
    assert response.status_code == 200, response.text
    return {c["key"]: c for c in response.json()["categories"]}


def counts(client):
    return {k: v["available_count"] for k, v in listing(client).items()}


def ids(client, category, **params):
    response = client.get(f"/practice/{category}", params=params)
    assert response.status_code == 200, response.text
    return [q["id"] for q in response.json()["questions"]]


def add_question(seeded, unit_slug, qtype, *, published=True, challenge=False, prompt=None):
    """A minimal question of any type appended to a unit (enough to be listed; used where answers are not submitted)."""
    with seeded() as db:
        unit = db.scalar(select(Unit).where(Unit.slug == unit_slug))
        order = (db.scalar(select(func.max(Question.sort_order)).where(Question.unit_id == unit.id)) or 0) + 1
        q = Question(unit_id=unit.id, type=qtype, prompt=prompt or f"{qtype}-{order}", sort_order=order, is_published=published,
                     is_challenge=challenge, options=[QuestionOption(text="right", is_correct=True), QuestionOption(text="wrong")])
        db.add(q)
        db.commit()
        return str(q.id)


# =====================================================================================================
# Access
# =====================================================================================================

@pytest.mark.parametrize("path", ["/practice", "/practice/vocabulary", "/practice/mixed"])
def test_access_rules(client, seeded, path):
    assert client.get(path).status_code == 401
    login(client)  # signed in, not onboarded
    response = client.get(path)
    assert response.status_code == 403 and response.json()["detail"] == "Onboarding required"


# =====================================================================================================
# Categories: shape, derivation, empty pools
# =====================================================================================================

def test_nothing_started_means_every_pool_is_empty_but_the_categories_are_still_listed(learner, seeded):
    body = learner.get("/practice").json()["categories"]
    assert [c["key"] for c in body] == ["mixed", "vocabulary", "translation", "grammar", "speaking"]
    assert [c["available_count"] for c in body] == [0, 0, 0, 0, 0]
    for category in ("mixed", "vocabulary", "translation", "grammar"):
        response = learner.get(f"/practice/{category}")
        assert response.status_code == 200
        assert response.json() == {"category": category, "available_count": 0, "questions": []}  # empty state, not an error


def test_index_shape_and_the_fixed_speaking_placeholder(started, seeded):
    categories = started.get("/practice").json()["categories"]
    assert categories[:4] == [
        {"key": "mixed", "available_count": 6},
        {"key": "vocabulary", "available_count": 5},
        {"key": "translation", "available_count": 1},
        {"key": "grammar", "available_count": 0},
    ]
    assert categories[4] == {"key": "speaking", "available_count": 0, "available": False, "reason": "coming_soon"}


@pytest.mark.parametrize("qtype, category", [
    ("multiple_choice", "vocabulary"), ("image_selection", "vocabulary"), ("listening", "vocabulary"), ("matching", "vocabulary"),
    ("drag_drop", "translation"), ("sentence_ordering", "translation"),
    ("fill_blank", "grammar"),
])
def test_categories_are_derived_from_the_question_type(started, seeded, qtype, category):
    before = counts(started)
    new_id_ = add_question(seeded, "greetings", qtype)
    after = counts(started)
    assert after[category] == before[category] + 1 and after["mixed"] == before["mixed"] + 1
    assert all(after[c] == before[c] for c in ("vocabulary", "translation", "grammar") if c != category)
    assert new_id_ in ids(started, category) and new_id_ in ids(started, "mixed")
    assert all(new_id_ not in ids(started, other) for other in ("vocabulary", "translation", "grammar") if other != category)


def test_no_category_column_or_migration_was_added():
    """Categories are derived from the question type: no stored category and no migration mentions one."""
    from pathlib import Path

    versions = Path(__file__).resolve().parent.parent / "alembic" / "versions"
    assert not [f.name for f in versions.glob("*.py") if "practice_category" in f.read_text(encoding="utf-8")]
    assert not hasattr(Question, "practice_category") and "practice_category" not in Question.__table__.c


def test_the_unknown_speaking_and_misspelled_categories_are_404(started):
    for bad in ("speaking", "Vocabulary", "MIXED", "listening", "grammar-", "x"):
        response = started.get(f"/practice/{bad}")
        assert response.status_code == 404 and response.json()["detail"] == "Practice category not found", bad


# =====================================================================================================
# Eligibility: published, non-challenge, unlocked AND started, own language
# =====================================================================================================

def test_challenge_and_unpublished_questions_are_never_offered(started, seeded):
    hidden_challenge = add_question(seeded, "greetings", "multiple_choice", challenge=True)
    hidden_draft = add_question(seeded, "greetings", "multiple_choice", published=False)
    assert counts(started)["vocabulary"] == 5
    served = ids(started, "mixed", limit=20)
    assert hidden_challenge not in served and hidden_draft not in served
    assert all(not q["is_challenge"] for q in started.get("/practice/mixed", params={"limit": 20}).json()["questions"])


def test_locked_units_are_not_offered(started, seeded):
    add_question(seeded, "introductions", "multiple_choice", prompt="locked-unit question")
    locked = {str(q.id) for q in questions_of(seeded, "introductions", challenge=False)}
    assert counts(started)["mixed"] == 6
    assert not locked & set(ids(started, "mixed", limit=20))


def test_unlocked_but_not_started_units_are_not_offered_until_started(learner, seeded):
    pass_unit(learner, seeded, "greetings")  # introductions is now unlocked ("available") but not started
    unit2 = {str(q.id) for q in questions_of(seeded, "introductions", challenge=False)}
    served = set(ids(learner, "mixed", limit=20))
    assert unit2 and not unit2 & served          # the answer endpoint would answer 409 "Unit not started"
    q = questions_of(seeded, "introductions", challenge=False)[0]
    assert learner.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)}).status_code == 409
    start(learner, seeded, "introductions")
    assert unit2 <= set(ids(learner, "mixed", limit=20))  # now offered, and now answerable
    assert learner.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)}).status_code == 200


def test_every_offered_question_is_answerable_through_the_existing_endpoint(started, seeded):
    for q in started.get("/practice/mixed", params={"limit": 20}).json()["questions"]:
        stored = next(s for s in questions_of(seeded, "greetings", challenge=False) if str(s.id) == q["id"])
        response = started.post(f"/questions/{q['id']}/answer", json={"submission_id": new_id(), "answer": correct_answer(stored)})
        assert response.status_code == 200 and response.json()["result"] == "correct"


def test_another_language_never_appears_even_with_a_progress_row(started, seeded):
    user = uid(seeded)
    with seeded() as db:
        course = Course(slug="es-a1", language_code="es", level="A1", title="Spanish", is_published=True)
        section = Section(slug="es-s", title="s", sort_order=1, is_published=True)
        unit = Unit(slug="es-1", title="es-1", sort_order=1, is_published=True)
        section.units.append(unit)
        course.sections.append(section)
        db.add(course)
        db.flush()
        question = Question(unit_id=unit.id, type="multiple_choice", prompt="hola?", sort_order=1, is_published=True,
                            options=[QuestionOption(text="hello", is_correct=True), QuestionOption(text="bye")])
        db.add(question)
        db.add(UnitProgress(user_id=user, unit_id=unit.id))  # even a (forged) started row must not expose it
        db.commit()
        spanish = str(question.id)
    assert counts(started) == {"mixed": 6, "vocabulary": 5, "translation": 1, "grammar": 0, "speaking": 0}
    assert spanish not in ids(started, "mixed", limit=20)


def test_unpublished_unit_content_disappears(started, seeded):
    mutate(seeded, lambda db: setattr(db.scalar(select(Unit).where(Unit.slug == "greetings")), "is_published", False))
    assert counts(started)["mixed"] == 0 and ids(started, "mixed") == []


def test_practice_pool_spans_started_units_in_path_order(learner, seeded):
    pass_unit(learner, seeded, "greetings")
    start(learner, seeded, "introductions")
    vocabulary_types = ("multiple_choice", "image_selection", "listening", "matching")
    g = [str(q.id) for q in questions_of(seeded, "greetings", challenge=False) if q.type in vocabulary_types]
    i = [str(q.id) for q in questions_of(seeded, "introductions", challenge=False) if q.type in vocabulary_types]
    # nothing answered yet: ties fall back to path position, then question order
    assert len(g) == 5 and len(i) == 6
    assert ids(learner, "vocabulary", limit=20) == g + i


# =====================================================================================================
# Ordering and rotation
# =====================================================================================================

def test_default_order_is_deterministic_and_repeatable(started, seeded):
    p1, p2, p3, p4 = (str(q.id) for q in base(seeded))
    g5, g6 = (str(q.id) for q in extras(seeded))
    assert ids(started, "vocabulary") == [p1, p2, p3, g5, g6]
    assert ids(started, "vocabulary") == ids(started, "vocabulary")
    assert ids(started, "translation") == [p4]


def test_never_answered_first_then_least_recently_answered(started, seeded):
    user, (p1, p2, p3, p4) = uid(seeded), base(seeded)
    put_answer(seeded, user, p1, NOW - 3 * DAY)
    put_answer(seeded, user, p2, NOW - 1 * DAY)
    put_answer(seeded, user, p1, NOW - 2 * DAY)  # P1 was last answered 2 days ago, P2 1 day ago
    g5, g6 = extras(seeded)
    # never answered first (P3, G5, G6 in question order), then P1 (answered longer ago), then P2
    assert ids(started, "vocabulary") == [str(p3.id), str(g5.id), str(g6.id), str(p1.id), str(p2.id)]


def test_answering_moves_a_question_to_the_back_so_repeated_sets_rotate(started, seeded):
    p1, p2, p3, _ = (str(q.id) for q in base(seeded))
    first = ids(started, "vocabulary", limit=1)
    assert first == [p1]
    answer(started, base(seeded)[0], True)
    assert ids(started, "vocabulary", limit=1) == [p2]
    answer(started, base(seeded)[1], False)
    assert ids(started, "vocabulary", limit=1) == [p3]
    answer(started, base(seeded)[2], True)
    for q in extras(seeded):  # the two reviewed questions are still unanswered, so they come next
        assert ids(started, "vocabulary", limit=1) == [str(q.id)]
        answer(started, q, True)
    assert ids(started, "vocabulary") == [p1, p2, p3, *(str(q.id) for q in extras(seeded))]  # all answered once: oldest first again


def test_challenge_answers_do_not_affect_practice_rotation(started, seeded):
    from tests.test_progress_security import challenge

    before = ids(started, "mixed")
    assert challenge(started, seeded, "greetings", correct_count=0).status_code == 200
    assert ids(started, "mixed") == before


def test_limit_bounds_and_available_count(started, seeded):
    full = started.get("/practice/mixed", params={"limit": 20}).json()
    small = started.get("/practice/mixed", params={"limit": 2}).json()
    assert len(small["questions"]) == 2 and small["available_count"] == full["available_count"] == 6
    assert [q["id"] for q in small["questions"]] == [q["id"] for q in full["questions"]][:2]
    assert len({q["id"] for q in full["questions"]}) == len(full["questions"])
    default = started.get("/practice/mixed").json()
    assert len(default["questions"]) == 6  # fewer than the default 10
    for bad in (0, -1, 21, "x"):
        assert started.get("/practice/mixed", params={"limit": bad}).status_code == 422


def test_a_large_pool_is_capped_at_the_default_and_maximum_limits(started, seeded):
    for n in range(17):
        add_question(seeded, "greetings", "multiple_choice")
    assert len(ids(started, "vocabulary")) == 10
    assert len(ids(started, "vocabulary", limit=20)) == 20  # capped at the maximum
    assert counts(started)["vocabulary"] == 22  # 5 seeded + 17 added: available_count is the whole pool


# =====================================================================================================
# Mixed
# =====================================================================================================

def test_mixed_interleaves_the_categories_round_robin(started, seeded):
    p1, p2, p3, p4 = (str(q.id) for q in base(seeded))
    g5, g6 = (str(q.id) for q in extras(seeded))
    g1 = add_question(seeded, "greetings", "fill_blank")
    g2 = add_question(seeded, "greetings", "fill_blank")
    t2 = add_question(seeded, "greetings", "sentence_ordering")
    # vocabulary [p1,p2,p3,g5,g6], translation [p4,t2], grammar [g1,g2]  ->  v,t,g,v,t,g,v,v,v
    assert ids(started, "mixed", limit=20) == [p1, p4, g1, p2, t2, g2, p3, g5, g6]
    assert ids(started, "mixed", limit=4) == [p1, p4, g1, p2]


def test_mixed_skips_an_empty_category_and_continues_with_the_rest(started, seeded):
    p1, p2, p3, p4 = (str(q.id) for q in base(seeded))
    g5, g6 = (str(q.id) for q in extras(seeded))
    assert ids(started, "mixed", limit=20) == [p1, p4, p2, p3, g5, g6]  # no grammar: v, t, v, v, v, v


def test_mixed_uses_each_category_own_rotation(started, seeded):
    user, (p1, p2, p3, p4) = uid(seeded), base(seeded)
    put_answer(seeded, user, p1, NOW - DAY)
    g5, g6 = extras(seeded)
    # p1 was answered, so it moves to the back of vocabulary; translation is untouched
    assert ids(started, "mixed", limit=20) == [str(p2.id), str(p4.id), str(p3.id), str(g5.id), str(g6.id), str(p1.id)]


# =====================================================================================================
# Reuse: answering through the existing endpoint drives XP, dashboard and mastery
# =====================================================================================================

def test_practice_answers_use_the_existing_scoring_xp_and_idempotency(started, seeded):
    served = started.get("/practice/vocabulary").json()["questions"][1]  # P2: "Auf Wiedersehen"
    stored = next(q for q in base(seeded) if str(q.id) == served["id"])
    sub = new_id()
    first = started.post(f"/questions/{stored.id}/answer", json={"submission_id": sub, "answer": correct_answer(stored)}).json()
    replay = started.post(f"/questions/{stored.id}/answer", json={"submission_id": sub, "answer": correct_answer(stored)}).json()
    assert first == replay and first["xp_awarded"] == 10
    again = started.post(f"/questions/{stored.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(stored)}).json()
    assert again["xp_awarded"] == 0
    assert started.get("/dashboard").json()["stats"]["xp_total"] == 10
    with seeded() as db:
        assert db.scalar(select(func.count()).select_from(QuestionAnswer)) == 2


def test_practice_answers_update_mastery_and_revision_with_no_extra_code(started, seeded):
    p2 = base(seeded)[1]
    served = started.get("/practice/vocabulary").json()["questions"][1]
    assert served["id"] == str(p2.id)
    answer(started, p2, False)
    assert statuses(started)["Auf Wiedersehen"] == "needs_review"
    assert revision(started)["words"][0]["word"] == "Auf Wiedersehen"
    assert started.get("/dashboard").json()["revision"]["needs_review_count"] == 1


def test_get_practice_never_writes(started, seeded):
    def snapshot():
        with seeded() as db:
            return [db.scalar(select(func.count()).select_from(m)) for m in (QuestionAnswer, ChallengeAttempt, UnitProgress, UserVocabulary, QuestionVocabulary)]

    before = snapshot()
    for _ in range(3):
        started.get("/practice")
        for category in ("mixed", "vocabulary", "translation", "grammar"):
            started.get(f"/practice/{category}")
    assert snapshot() == before


def test_learners_have_independent_rotation(client, seeded):
    onboard(client, "alice-token", unlock_all=False)
    start(client, seeded, "greetings")
    answer(client, base(seeded)[0], True)
    assert ids(client, "vocabulary", limit=1) != [str(base(seeded)[0].id)]
    onboard(client, "bob-token", unlock_all=False)
    assert counts(client)["mixed"] == 0
    start(client, seeded, "greetings")
    assert ids(client, "vocabulary", limit=1) == [str(base(seeded)[0].id)]  # Bob has answered nothing: P1 first


# =====================================================================================================
# No answer data
# =====================================================================================================

def test_practice_payloads_are_allow_listed_and_answer_free(started, seeded):
    all_questions = [q for u in ("greetings", "introductions", "people-and-family") for q in questions_of(seeded, u)]
    explanations = {q.explanation for q in all_questions if q.explanation}
    for category in ("mixed", "vocabulary", "translation", "grammar"):
        response = started.get(f"/practice/{category}", params={"limit": 20})
        body = response.json()
        assert set(body) == {"category", "available_count", "questions"}
        assert find_leaks(body) == []
        assert not any(e in response.text for e in explanations)
        for q in body["questions"]:
            assert set(q) == {"id", "type", "prompt", "hint", "prompt_image_ref", "prompt_audio_ref", "difficulty", "is_challenge", "text_language_code", "is_fallback", "options"}
            assert all(set(o) == {"id", "text", "image_ref", "audio_ref", "side"} for o in q["options"])
    index = started.get("/practice")
    assert find_leaks(index.json()) == [] and not any(e in index.text for e in explanations)
    unit_list = started.get(f"/units/{unit_id_of(seeded, 'greetings')}/questions").json()
    served = started.get("/practice/mixed").json()["questions"][0]
    assert set(served) == set(unit_list[0])  # the same serializer as the unit question list


def test_practice_options_do_not_reveal_which_option_is_correct(started, seeded):
    correct = {str(o.id) for q in base(seeded) for o in q.options if o.is_correct or o.correct_position is not None or o.match_key}
    served = started.get("/practice/mixed", params={"limit": 20}).json()["questions"]
    for q in served:
        assert all(set(o) == {"id", "text", "image_ref", "audio_ref", "side"} for o in q["options"])
    # ids appear (the client must send them back) but nothing marks them
    assert correct <= {o["id"] for q in served for o in q["options"]}
    assert "is_correct" not in json.dumps(served) and "correct_position" not in json.dumps(served) and "match_key" not in json.dumps(served)


# =====================================================================================================
# Revision alignment (Feature 08 decision 9)
# =====================================================================================================

def test_revision_only_offers_questions_of_unlocked_and_started_units(learner, seeded):
    pass_unit(learner, seeded, "greetings")  # introductions: unlocked, not started
    words = [w for (w,) in _word_ids(seeded, "introductions")]
    mutate(seeded, lambda db: [db.add(UserVocabulary(user_id=uid(seeded), vocabulary_id=w)) for w in words])  # encountered another way
    unit2 = {str(q.id) for q in questions_of(seeded, "introductions", challenge=False)}
    body = revision(learner, limit=20)
    assert not unit2 & {q["id"] for q in body["questions"]}
    assert not {"ich", "heißen"} & {w["word"] for w in body["words"]}
    assert learner.get("/dashboard").json()["revision"]["due_count"] == body["summary"]["due_count"]
    start(learner, seeded, "introductions")
    assert unit2 & {q["id"] for q in revision(learner, limit=20)["questions"]}


def _word_ids(seeded, slug):
    with seeded() as db:
        return list(db.execute(select(Vocabulary.id).join(Unit, Unit.id == Vocabulary.unit_id).where(Unit.slug == slug)))


def test_open_unit_ids_requires_unlocked_and_started():
    from types import SimpleNamespace

    from app.services.progress import open_unit_ids

    def state(locked, started):
        return SimpleNamespace(is_locked=locked, progress=object() if started else None)

    assert open_unit_ids({"a": state(False, True), "b": state(False, False), "c": state(True, False), "d": state(True, True)}) == {"a"}
