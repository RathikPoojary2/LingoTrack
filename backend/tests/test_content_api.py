"""Feature 04 black-box API tests: learning content read endpoints.

MOCKED Google verification and in-memory SQLite seeded with the real German content; no Neon database.
Written against .claude/spec/feature-04-spec.md and .claude/spec/features.md.
"""
import json
import re
import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest
from sqlalchemy import select

from app.core.config import get_settings
from app.models.course import Course, Section, Unit
from app.models.question import Question, QuestionOption
from app.models.user import User
from app.models.vocabulary import Sentence, SentenceTranslation, Vocabulary, VocabularyTranslation
from tests.content_fixtures import client, session_factory, verifier, seeded, login, onboard  # noqa: F401

UNKNOWN = "5b0e7a52-3a54-4f0e-9a4b-0d3c1f6c9e11"
FORBIDDEN_KEYS = {
    "is_correct", "correct_position", "match_key", "explanation", "correct", "answer", "answers",
    "correct_answer", "solution", "position", "correct_option", "correct_options", "answer_key",
}
OPTION_KEYS = {"id", "text", "image_ref", "audio_ref", "side"}
QUESTION_KEYS = {
    "id", "type", "prompt", "hint", "prompt_image_ref", "prompt_audio_ref", "difficulty", "is_challenge",
    "text_language_code", "is_fallback", "options",
}
PUBLISHED_TYPES = {"multiple_choice", "matching", "drag_drop", "sentence_ordering", "fill_blank"}


def content_paths(course_id=UNKNOWN, section_id=UNKNOWN, unit_id=UNKNOWN):
    return [
        "/courses",
        f"/courses/{course_id}",
        "/sections",
        f"/sections/{section_id}",
        f"/units/{unit_id}",
        f"/units/{unit_id}/questions",
    ]


# --- helpers -------------------------------------------------------------------------------------

def structure(client):
    """(course, section, [unit summaries]) discovered through the API itself."""
    courses = client.get("/courses").json()
    assert len(courses) == 1, courses
    detail = client.get(f"/courses/{courses[0]['id']}").json()
    assert len(detail["sections"]) == 1
    section = detail["sections"][0]
    return detail, section, section["units"]


def unit_by_slug(units, title):
    return next(u for u in units if u["title"] == title)


def all_responses(client):
    """Every JSON body from every content endpoint for the signed-in user."""
    bodies = []
    courses = client.get("/courses")
    bodies.append(courses.json())
    for c in courses.json():
        bodies.append(client.get(f"/courses/{c['id']}").json())
        sections = client.get("/sections", params={"course_id": c["id"]})
        bodies.append(sections.json())
    sections = client.get("/sections")
    bodies.append(sections.json())
    for s in sections.json():
        bodies.append(client.get(f"/sections/{s['id']}").json())
        for u in s["units"]:
            bodies.append(client.get(f"/units/{u['id']}").json())
            for params in (None, {"challenge": "true"}, {"challenge": "false"}):
                r = client.get(f"/units/{u['id']}/questions", params=params)
                assert r.status_code == 200
                bodies.append(r.json())
    return bodies


def walk(node, path=""):
    """Yield (path, key, value) for every dict key anywhere in a JSON document."""
    if isinstance(node, dict):
        for k, v in node.items():
            yield path, k, v
            yield from walk(v, f"{path}/{k}")
    elif isinstance(node, list):
        for i, v in enumerate(node):
            yield from walk(v, f"{path}[{i}]")


def strings(node):
    if isinstance(node, str):
        yield node
    elif isinstance(node, dict):
        for k, v in node.items():
            yield from strings(v)
    elif isinstance(node, list):
        for v in node:
            yield from strings(v)


def set_flag(session_factory, model, ident, **values):
    with session_factory() as db:
        row = db.get(model, uuid.UUID(ident) if isinstance(ident, str) else ident)
        for k, v in values.items():
            setattr(row, k, v)
        db.commit()


def questions_of(client, unit_id, **params):
    r = client.get(f"/units/{unit_id}/questions", params=params or None)
    assert r.status_code == 200, r.text
    return r.json()


@pytest.fixture
def alice(client, seeded):
    onboard(client, "alice-token", "en", "de")
    return client


def greetings_unit(client):
    _, _, units = structure(client)
    return unit_by_slug(units, "Greetings")


# --- 1. authentication / onboarding gating ---------------------------------------------------------

@pytest.mark.parametrize("path", content_paths())
def test_no_session_is_401(client, seeded, path):
    assert client.get(path).status_code == 401


@pytest.mark.parametrize("path", content_paths())
def test_garbage_cookie_is_401(client, seeded, path):
    client.cookies.set(get_settings().session_cookie_name, "garbage")
    assert client.get(path).status_code == 401


@pytest.mark.parametrize("path", content_paths())
def test_expired_token_is_401(client, seeded, path):
    user_id = login(client)["id"]
    now = datetime.now(timezone.utc)
    token = jwt.encode(
        {"sub": user_id, "iat": now - timedelta(hours=2), "exp": now - timedelta(hours=1)},
        get_settings().jwt_secret.get_secret_value(),
        algorithm="HS256",
    )
    client.cookies.clear()
    client.cookies.set(get_settings().session_cookie_name, token)
    assert client.get(path).status_code == 401


@pytest.mark.parametrize("path", content_paths())
def test_disabled_account_is_403(client, seeded, path):
    onboard(client)
    with seeded() as db:
        user = db.scalar(select(User))
        user.status = "disabled"
        db.commit()
    assert client.get(path).status_code == 403


@pytest.mark.parametrize("path", content_paths())
def test_not_onboarded_user_gets_403_onboarding_required(client, seeded, path):
    login(client, "alice-token")
    response = client.get(path)
    assert response.status_code == 403
    assert response.json()["detail"] == "Onboarding required"


# --- 2. language scoping ---------------------------------------------------------------------------

def test_german_learner_sees_the_german_a1_course(alice):
    courses = alice.get("/courses").json()
    assert len(courses) == 1
    assert courses[0]["language"]["code"] == "de"
    assert courses[0]["level"] == "A1"


def test_spanish_learner_gets_empty_lists(client, seeded):
    onboard(client, "alice-token", "en", "es")
    assert client.get("/courses").json() == []
    assert client.get("/sections").json() == []


def test_spanish_learner_gets_404_for_german_resources(client, seeded):
    onboard(client, "alice-token", "en", "de")
    course, section, units = structure(client)
    unit = units[0]
    client.cookies.clear()
    onboard(client, "bob-token", "en", "es")
    assert client.get(f"/courses/{course['id']}").status_code == 404
    assert client.get(f"/sections/{section['id']}").status_code == 404
    assert client.get("/sections", params={"course_id": course["id"]}).json() == []
    assert client.get(f"/units/{unit['id']}").status_code == 404
    assert client.get(f"/units/{unit['id']}/questions").status_code == 404
    assert client.get(f"/units/{unit['id']}/questions", params={"challenge": "true"}).status_code == 404


def test_404_body_is_identical_for_unknown_unpublished_and_other_language(client, seeded):
    onboard(client, "alice-token", "en", "de")
    course, section, units = structure(client)
    unit = units[0]
    # a Spanish learner for "other language"
    client.cookies.clear()
    onboard(client, "bob-token", "en", "es")
    other = {
        "course": client.get(f"/courses/{course['id']}"),
        "section": client.get(f"/sections/{section['id']}"),
        "unit": client.get(f"/units/{unit['id']}"),
        "questions": client.get(f"/units/{unit['id']}/questions"),
    }
    unknown = {
        "course": client.get(f"/courses/{UNKNOWN}"),
        "section": client.get(f"/sections/{UNKNOWN}"),
        "unit": client.get(f"/units/{UNKNOWN}"),
        "questions": client.get(f"/units/{UNKNOWN}/questions"),
    }
    # unpublished (German learner)
    set_flag(seeded, Unit, unit["id"], is_published=False)
    set_flag(seeded, Section, section["id"], is_published=False)
    set_flag(seeded, Course, course["id"], is_published=False)
    client.cookies.clear()
    login(client, "alice-token")
    unpublished = {
        "course": client.get(f"/courses/{course['id']}"),
        "section": client.get(f"/sections/{section['id']}"),
        "unit": client.get(f"/units/{unit['id']}"),
        "questions": client.get(f"/units/{unit['id']}/questions"),
    }
    for kind in other:
        for group in (other, unknown, unpublished):
            assert group[kind].status_code == 404, (kind, group[kind].text)
        assert other[kind].json() == unknown[kind].json() == unpublished[kind].json(), kind
        assert other[kind].text == unknown[kind].text == unpublished[kind].text, kind
        # the id of the missing resource must not be echoed back
        for group in (other, unknown, unpublished):
            assert UNKNOWN not in group[kind].text


def test_unknown_well_formed_ids_are_404(alice):
    for path in (f"/courses/{UNKNOWN}", f"/sections/{UNKNOWN}", f"/units/{UNKNOWN}", f"/units/{UNKNOWN}/questions"):
        assert alice.get(path).status_code == 404, path
    assert alice.get("/sections", params={"course_id": UNKNOWN}).json() == []


def test_malformed_ids_are_422_not_500(alice):
    for path in ("/courses/nope", "/sections/nope", "/units/nope", "/units/nope/questions", "/units/123/questions"):
        assert alice.get(path).status_code == 422, path
    assert alice.get("/sections", params={"course_id": "nope"}).status_code == 422
    unit = greetings_unit(alice)
    assert alice.get(f"/units/{unit['id']}/questions", params={"challenge": "maybe"}).status_code == 422


# --- 3. publication visibility ---------------------------------------------------------------------

def test_unpublished_course_is_invisible_everywhere(alice, seeded):
    course, section, units = structure(alice)
    set_flag(seeded, Course, course["id"], is_published=False)
    assert alice.get("/courses").json() == []
    assert alice.get("/sections").json() == []
    assert alice.get("/sections", params={"course_id": course["id"]}).json() == []
    assert alice.get(f"/courses/{course['id']}").status_code == 404
    assert alice.get(f"/sections/{section['id']}").status_code == 404
    for u in units:
        assert alice.get(f"/units/{u['id']}").status_code == 404
        assert alice.get(f"/units/{u['id']}/questions").status_code == 404


def test_unpublished_section_is_invisible_with_its_units(alice, seeded):
    course, section, units = structure(alice)
    set_flag(seeded, Section, section["id"], is_published=False)
    assert len(alice.get("/courses").json()) == 1  # course itself still visible
    assert alice.get(f"/courses/{course['id']}").json()["sections"] == []
    assert alice.get("/sections").json() == []
    assert alice.get(f"/sections/{section['id']}").status_code == 404
    for u in units:
        assert alice.get(f"/units/{u['id']}").status_code == 404
        assert alice.get(f"/units/{u['id']}/questions").status_code == 404


def test_unpublished_unit_is_invisible_but_siblings_remain(alice, seeded):
    course, section, units = structure(alice)
    hidden, *rest = units
    set_flag(seeded, Unit, hidden["id"], is_published=False)
    detail = alice.get(f"/courses/{course['id']}").json()
    assert [u["id"] for u in detail["sections"][0]["units"]] == [u["id"] for u in rest]
    assert [u["id"] for u in alice.get(f"/sections/{section['id']}").json()["units"]] == [u["id"] for u in rest]
    assert [u["id"] for u in alice.get("/sections").json()[0]["units"]] == [u["id"] for u in rest]
    assert alice.get(f"/units/{hidden['id']}").status_code == 404
    assert alice.get(f"/units/{hidden['id']}/questions").status_code == 404
    for u in rest:
        assert alice.get(f"/units/{u['id']}").status_code == 200


def test_unpublished_questions_disappear_from_questions_and_challenge_count(alice, seeded):
    unit = greetings_unit(alice)
    before = questions_of(alice, unit["id"])
    challenge_before = alice.get(f"/units/{unit['id']}").json()["challenge_question_count"]
    victims = [q for q in before if q["is_challenge"]][:1] + [q for q in before if not q["is_challenge"]][:2]
    assert len(victims) == 3
    for q in victims:
        set_flag(seeded, Question, q["id"], is_published=False)
    after = questions_of(alice, unit["id"])
    gone = {q["id"] for q in victims}
    assert {q["id"] for q in after} == {q["id"] for q in before} - gone
    assert gone.isdisjoint({q["id"] for q in questions_of(alice, unit["id"], challenge="true")})
    assert gone.isdisjoint({q["id"] for q in questions_of(alice, unit["id"], challenge="false")})
    assert alice.get(f"/units/{unit['id']}").json()["challenge_question_count"] == challenge_before - 1


def test_all_questions_unpublished_gives_empty_list_not_404(alice, seeded):
    unit = greetings_unit(alice)
    for q in questions_of(alice, unit["id"]):
        set_flag(seeded, Question, q["id"], is_published=False)
    assert questions_of(alice, unit["id"]) == []
    assert alice.get(f"/units/{unit['id']}").json()["challenge_question_count"] == 0


# --- 4. response schema ----------------------------------------------------------------------------

def test_course_list_schema(alice):
    course = alice.get("/courses").json()[0]
    assert course["language"] == {"code": "de", "name": "German", "native_name": "Deutsch"}
    assert course["level"] == "A1"
    assert course["title"]
    uuid.UUID(course["id"])


def test_course_detail_has_published_sections_and_units_in_sort_order(alice, seeded):
    course, section, units = structure(alice)
    assert course["language"]["code"] == "de"
    for u in units:
        # Feature 05 adds is_locked and status (additive); every Feature 04 field is still present.
        assert set(u) == {"id", "slug", "title", "goal", "illustration_ref", "sort_order", "is_locked", "status"}
    assert [u["sort_order"] for u in units] == sorted(u["sort_order"] for u in units)
    assert [u["title"] for u in units] == ["Greetings", "Introductions", "People and Family"]
    assert "vocabulary" not in json.dumps(course) and "questions" not in course
    # reorder + hide in the DB: sort_order decides, unpublished are omitted
    with seeded() as db:
        rows = {u.title: u for u in db.scalars(select(Unit))}
        rows["Greetings"].sort_order = 30
        rows["Introductions"].is_published = False
        db.commit()
    detail = alice.get(f"/courses/{course['id']}").json()
    assert [u["title"] for u in detail["sections"][0]["units"]] == ["People and Family", "Greetings"]


def test_section_endpoints_agree(alice):
    course, section, units = structure(alice)
    assert alice.get(f"/sections/{section['id']}").json() == section
    assert alice.get("/sections").json() == [section]
    assert alice.get("/sections", params={"course_id": course["id"]}).json() == [section]
    assert section["course_id"] == course["id"]


# --- 5. GET /units/{id} ----------------------------------------------------------------------------

def test_unit_detail_english_user(alice, seeded):
    unit = greetings_unit(alice)
    body = alice.get(f"/units/{unit['id']}").json()
    assert body["title"] == "Greetings"
    assert body["vocabulary"] and body["sentences"]
    with seeded() as db:
        words = list(db.scalars(select(Vocabulary).where(Vocabulary.unit_id == uuid.UUID(unit["id"])).order_by(Vocabulary.sort_order)))
        sents = list(db.scalars(select(Sentence).where(Sentence.unit_id == uuid.UUID(unit["id"])).order_by(Sentence.sort_order)))
    assert [v["word"] for v in body["vocabulary"]] == [w.word for w in words]
    assert [s["text"] for s in body["sentences"]] == [s.text for s in sents]
    for v in body["vocabulary"]:
        assert v["meaning"]
        assert v["meaning_language"] == "en"
        assert v["is_fallback"] is False
    for s in body["sentences"]:
        assert s["translation"]
        assert s["translation_language"] == "en"
        assert s["is_fallback"] is False


def test_unit_detail_vocabulary_follows_sort_order_after_reordering(alice, seeded):
    unit = greetings_unit(alice)
    with seeded() as db:
        words = list(db.scalars(select(Vocabulary).where(Vocabulary.unit_id == uuid.UUID(unit["id"])).order_by(Vocabulary.sort_order)))
        n = len(words)
        for i, w in enumerate(words):  # reverse, via temporary high values to respect UNIQUE
            w.sort_order = 1000 + (n - i)
        db.commit()
        expected = [w.word for w in sorted(words, key=lambda w: w.sort_order)]
    assert [v["word"] for v in alice.get(f"/units/{unit['id']}").json()["vocabulary"]] == expected


def test_hindi_interface_user_falls_back_to_english_and_flags_it(client, seeded):
    onboard(client, "alice-token", "en", "de")
    unit = greetings_unit(client)
    onboard(client, "bob-token", "hi", "de")
    body = client.get(f"/units/{unit['id']}").json()
    for v in body["vocabulary"]:
        assert v["meaning"]
        assert v["meaning_language"] == "en"
        assert v["is_fallback"] is True
    for s in body["sentences"]:
        assert s["translation"]
        assert s["translation_language"] == "en"
        assert s["is_fallback"] is True


def test_hindi_translation_row_is_used_only_for_that_word_and_sentence(client, seeded):
    onboard(client, "alice-token", "en", "de")
    unit = greetings_unit(client)
    english = client.get(f"/units/{unit['id']}").json()
    word_id, sent_id = english["vocabulary"][0]["id"], english["sentences"][0]["id"]
    with seeded() as db:
        db.add(VocabularyTranslation(vocabulary_id=uuid.UUID(word_id), language_code="hi", meaning="नमस्ते"))
        db.add(SentenceTranslation(sentence_id=uuid.UUID(sent_id), language_code="hi", translation="आप कैसे हैं?"))
        db.commit()
    onboard(client, "bob-token", "hi", "de")
    body = client.get(f"/units/{unit['id']}").json()
    first = body["vocabulary"][0]
    assert (first["id"], first["meaning"], first["meaning_language"], first["is_fallback"]) == (word_id, "नमस्ते", "hi", False)
    for v in body["vocabulary"][1:]:
        assert v["is_fallback"] is True and v["meaning_language"] == "en"
    s0 = body["sentences"][0]
    assert (s0["id"], s0["translation"], s0["translation_language"], s0["is_fallback"]) == (sent_id, "आप कैसे हैं?", "hi", False)
    for s in body["sentences"][1:]:
        assert s["is_fallback"] is True and s["translation_language"] == "en"
    # the English user is unaffected by the Hindi row
    client.cookies.clear()
    login(client, "alice-token")
    assert client.get(f"/units/{unit['id']}").json() == english


def test_word_without_any_translation_returns_null_meaning_and_fallback(client, seeded):
    onboard(client, "alice-token", "en", "de")
    unit = greetings_unit(client)
    data = client.get(f"/units/{unit['id']}").json()
    word_id, sent_id = data["vocabulary"][0]["id"], data["sentences"][0]["id"]
    with seeded() as db:
        for t in db.scalars(select(VocabularyTranslation).where(VocabularyTranslation.vocabulary_id == uuid.UUID(word_id))):
            db.delete(t)
        for t in db.scalars(select(SentenceTranslation).where(SentenceTranslation.sentence_id == uuid.UUID(sent_id))):
            db.delete(t)
        db.commit()
    for creds, iface in (("alice-token", "en"), ("bob-token", "hi")):
        client.cookies.clear()
        if creds == "bob-token":
            onboard(client, creds, iface, "de")
        else:
            login(client, creds)
        body = client.get(f"/units/{unit['id']}").json()
        assert body["vocabulary"][0]["meaning"] is None
        assert body["vocabulary"][0]["is_fallback"] is True
        assert body["sentences"][0]["translation"] is None
        assert body["sentences"][0]["is_fallback"] is True
        assert body["vocabulary"][1]["meaning"]  # others unaffected


def test_pass_threshold_defaults_to_70_and_reflects_db_change(alice, seeded):
    unit = greetings_unit(alice)
    assert alice.get(f"/units/{unit['id']}").json()["pass_threshold_percent"] == 70
    set_flag(seeded, Unit, unit["id"], pass_threshold_percent=85)
    assert alice.get(f"/units/{unit['id']}").json()["pass_threshold_percent"] == 85


def test_challenge_question_count_matches_published_challenge_questions(alice, seeded):
    _, _, units = structure(alice)
    for u in units:
        with seeded() as db:
            expected = len(list(db.scalars(select(Question).where(
                Question.unit_id == uuid.UUID(u["id"]), Question.is_published.is_(True), Question.is_challenge.is_(True)
            ))))
        body = alice.get(f"/units/{u['id']}").json()
        assert body["challenge_question_count"] == expected
        assert expected == len(questions_of(alice, u["id"], challenge="true"))
        assert expected > 0
    # unpublished listening/image_selection questions are never counted, even if flagged as challenge
    with seeded() as db:
        hidden = list(db.scalars(select(Question).where(Question.is_published.is_(False))))
        assert hidden, "seed should contain unpublished questions"
        for q in hidden:
            q.is_challenge = True
        db.commit()
    for u in units:
        with seeded() as db:
            published = len(list(db.scalars(select(Question).where(
                Question.unit_id == uuid.UUID(u["id"]), Question.is_published.is_(True), Question.is_challenge.is_(True)
            ))))
        assert alice.get(f"/units/{u['id']}").json()["challenge_question_count"] == published


# --- 6. GET /units/{id}/questions ------------------------------------------------------------------

def test_questions_only_published_ordered_and_filtered(alice, seeded):
    _, _, units = structure(alice)
    seen_types = set()
    for u in units:
        questions = questions_of(alice, u["id"])
        with seeded() as db:
            expected = [str(q.id) for q in db.scalars(select(Question).where(
                Question.unit_id == uuid.UUID(u["id"]), Question.is_published.is_(True)).order_by(Question.sort_order))]
            hidden = {str(q.id) for q in db.scalars(select(Question).where(
                Question.unit_id == uuid.UUID(u["id"]), Question.is_published.is_(False)))}
        assert [q["id"] for q in questions] == expected
        assert hidden and hidden.isdisjoint(expected)
        seen_types |= {q["type"] for q in questions}
        assert not {q["type"] for q in questions} & {"listening", "image_selection"}
        challenge = questions_of(alice, u["id"], challenge="true")
        practice = questions_of(alice, u["id"], challenge="false")
        assert challenge and practice
        assert all(q["is_challenge"] for q in challenge)
        assert not any(q["is_challenge"] for q in practice)
        assert [q["id"] for q in challenge] == [q["id"] for q in questions if q["is_challenge"]]
        assert [q["id"] for q in practice] == [q["id"] for q in questions if not q["is_challenge"]]
        assert len(challenge) + len(practice) == len(questions)
    assert seen_types == PUBLISHED_TYPES


def test_listening_and_image_questions_appear_once_published(alice, seeded):
    _, _, units = structure(alice)
    shown = set()
    with seeded() as db:
        hidden = list(db.scalars(select(Question).where(Question.is_published.is_(False))))
        # Hidden questions are the media questions waiting for assets plus the unpublished Feature 07 practice
        # drafts (single-choice, no media); publishing the drafts is exercised by the revision tests.
        hidden = [q for q in hidden if q.type in ("listening", "image_selection")]
        assert hidden
        by_unit = {}
        for q in hidden:
            q.prompt_audio_ref = "audio/test.mp3" if q.type == "listening" else None
            if q.type == "image_selection":
                for o in db.scalars(select(QuestionOption).where(QuestionOption.question_id == q.id)):
                    o.image_ref = f"img/{o.id}.png"
            q.is_published = True
            by_unit.setdefault(str(q.unit_id), []).append((str(q.id), q.type))
        db.commit()
    for unit_id, expected in by_unit.items():
        got = {q["id"]: q for q in questions_of(alice, unit_id)}
        for qid, qtype in expected:
            assert qid in got and got[qid]["type"] == qtype
            shown.add(qtype)
            if qtype == "listening":
                assert got[qid]["prompt_audio_ref"] == "audio/test.mp3"
            if qtype == "image_selection":
                assert all(o["image_ref"] for o in got[qid]["options"])
    assert shown == {"listening", "image_selection"}


def _first_of_type(alice, qtype):
    _, _, units = structure(alice)
    for u in units:
        for q in questions_of(alice, u["id"]):
            if q["type"] == qtype:
                return u, q
    raise AssertionError(f"no {qtype} question in seed")


def _db_options(seeded, qid):
    with seeded() as db:
        return list(db.scalars(select(QuestionOption).where(QuestionOption.question_id == uuid.UUID(qid))))


def test_sentence_ordering_options_are_shuffled_and_complete(alice, seeded):
    unit, question = _first_of_type(alice, "sentence_ordering")
    db_options = _db_options(seeded, question["id"])
    correct_order = [o.text for o in sorted(db_options, key=lambda o: o.correct_position)]
    expected_ids = {str(o.id) for o in db_options}
    orders = []
    for _ in range(30):
        q = next(x for x in questions_of(alice, unit["id"]) if x["id"] == question["id"])
        assert {o["id"] for o in q["options"]} == expected_ids
        assert len(q["options"]) == len(db_options)
        assert sorted(o["text"] for o in q["options"]) == sorted(correct_order)
        orders.append([o["text"] for o in q["options"]])
    assert any(order != correct_order for order in orders), "options always came back in the correct order"
    assert len({tuple(o) for o in orders}) > 1, "options were never reshuffled between calls"


def test_option_ids_are_stable_and_sets_identical_across_calls(alice, seeded):
    _, _, units = structure(alice)
    snapshots = []
    for _ in range(5):
        snap = {}
        for u in units:
            for q in questions_of(alice, u["id"]):
                snap[q["id"]] = {o["text"] + "|" + str(o["side"]): o["id"] for o in q["options"]}
        snapshots.append(snap)
    assert all(s == snapshots[0] for s in snapshots)
    # ids are exactly the stored option ids (a fixed identity, not a per-call token)
    with seeded() as db:
        stored = {str(o.id) for o in db.scalars(select(QuestionOption))}
    for qid, opts in snapshots[0].items():
        assert set(opts.values()) <= stored


def test_multiple_choice_options_do_not_reveal_the_answer(alice, seeded):
    unit, question = _first_of_type(alice, "multiple_choice")
    assert len(question["options"]) >= 2
    for o in question["options"]:
        assert set(o) == OPTION_KEYS
        assert o["side"] is None
    assert set(question) == QUESTION_KEYS
    correct = next(o for o in _db_options(seeded, question["id"]) if o.is_correct)
    # the correct option is not pinned to a position and its id is not distinguishable by shape
    positions = set()
    for _ in range(40):
        q = next(x for x in questions_of(alice, unit["id"]) if x["id"] == question["id"])
        positions.add([o["id"] for o in q["options"]].index(str(correct.id)))
    assert len(positions) > 1, "correct option always at the same position"
    ids = [o["id"] for o in question["options"]]
    assert all(re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", i) for i in ids)
    assert len({i[14] for i in ids}) == 1  # same UUID version for all options (no tell in the version nibble)


def test_matching_returns_left_items_then_right_items(alice, seeded):
    unit, _ = _first_of_type(alice, "matching")
    _, _, units = structure(alice)
    count = 0
    for u in units:
        for q in questions_of(alice, u["id"]):
            if q["type"] != "matching":
                continue
            count += 1
            sides = [o["side"] for o in q["options"]]
            n = sides.count("left")
            assert n >= 2 and sides == ["left"] * n + ["right"] * n
            db_options = _db_options(seeded, q["id"])
            assert {o["id"] for o in q["options"]} == {str(o.id) for o in db_options}
            left, right = q["options"][:n], q["options"][n:]
            key_of = {str(o.id): o.match_key for o in db_options}
            # pairs must not line up index-by-index in every call (that would reveal them)
            aligned = 0
            for _ in range(30):
                again = next(x for x in questions_of(alice, u["id"]) if x["id"] == q["id"])
                a_left, a_right = again["options"][:n], again["options"][n:]
                if all(key_of[l["id"]] == key_of[r["id"]] for l, r in zip(a_left, a_right)):
                    aligned += 1
            assert aligned < 30, "left/right items always come back as aligned pairs"
    assert count >= 1


def test_non_matching_questions_have_null_side(alice):
    _, _, units = structure(alice)
    for u in units:
        for q in questions_of(alice, u["id"]):
            if q["type"] != "matching":
                assert all(o["side"] is None for o in q["options"]), q["type"]
            else:
                assert all(o["side"] in ("left", "right") for o in q["options"])


def test_is_fallback_and_text_language_on_questions(client, seeded):
    onboard(client, "alice-token", "en", "de")
    unit = greetings_unit(client)
    for q in questions_of(client, unit["id"]):
        assert q["text_language_code"] == "en"
        assert q["is_fallback"] is False
    onboard(client, "bob-token", "hi", "de")
    for q in questions_of(client, unit["id"]):
        assert q["text_language_code"] == "en"
        assert q["is_fallback"] is True


def test_question_and_option_keys_are_exactly_the_allow_list(alice):
    _, _, units = structure(alice)
    for u in units:
        for q in questions_of(alice, u["id"]):
            assert set(q) == QUESTION_KEYS
            assert q["difficulty"] in (1, 2, 3)
            for o in q["options"]:
                assert set(o) == OPTION_KEYS


# --- 7. SECURITY: no answer data anywhere ----------------------------------------------------------

def _seed_explanations(seeded):
    with seeded() as db:
        values = [q.explanation for q in db.scalars(select(Question)) if q.explanation]
    assert len(values) > 20
    return values


def _assert_no_answer_data(bodies, raw_texts, explanations):
    uuid_re = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
    for body in bodies:
        for path, key, value in walk(body):
            assert key not in FORBIDDEN_KEYS, f"forbidden key {key!r} at {path}"
            assert "match" not in key.lower() and "pair" not in key.lower(), f"revealing key {key!r} at {path}"
            assert "correct" not in key.lower() and "answer" not in key.lower(), f"revealing key {key!r} at {path}"
            if key == "options":
                for opt in value:
                    assert uuid_re.match(opt["id"]), opt["id"]
                    lowered = opt["id"].lower()
                    assert "match" not in lowered and "pair" not in lowered
        for s in strings(body):
            for e in explanations:
                assert e not in s, "explanation text leaked"
    for text in raw_texts:
        for e in explanations:
            assert e not in text, "explanation text leaked in raw response"
            assert json.dumps(e, ensure_ascii=False)[1:-1] not in text
            assert json.dumps(e)[1:-1] not in text
        assert "pair1" not in text and "match_key" not in text and "is_correct" not in text


def _collect(client):
    bodies, raws = [], []
    courses = client.get("/courses")
    raws.append(courses.text)
    bodies.append(courses.json())
    for c in courses.json():
        r = client.get(f"/courses/{c['id']}")
        raws.append(r.text)
        bodies.append(r.json())
        r = client.get("/sections", params={"course_id": c["id"]})
        raws.append(r.text)
        bodies.append(r.json())
    r = client.get("/sections")
    raws.append(r.text)
    bodies.append(r.json())
    for s in r.json():
        rs = client.get(f"/sections/{s['id']}")
        raws.append(rs.text)
        bodies.append(rs.json())
        for u in s["units"]:
            ru = client.get(f"/units/{u['id']}")
            raws.append(ru.text)
            bodies.append(ru.json())
            for params in (None, {"challenge": "true"}, {"challenge": "false"}):
                rq = client.get(f"/units/{u['id']}/questions", params=params)
                assert rq.status_code == 200
                raws.append(rq.text)
                bodies.append(rq.json())
    return bodies, raws


def test_no_answer_fields_or_explanations_in_any_response_english_user(alice, seeded):
    bodies, raws = _collect(alice)
    assert len(bodies) > 15
    _assert_no_answer_data(bodies, raws, _seed_explanations(seeded))


def test_no_answer_fields_or_explanations_in_any_response_hindi_user(client, seeded):
    onboard(client, "bob-token", "hi", "de")
    bodies, raws = _collect(client)
    assert len(bodies) > 15
    _assert_no_answer_data(bodies, raws, _seed_explanations(seeded))


def test_no_answer_data_even_after_publishing_hidden_questions(alice, seeded):
    with seeded() as db:
        for q in db.scalars(select(Question).where(Question.is_published.is_(False))):
            q.prompt_audio_ref = "audio/x.mp3"
            q.is_published = True
        db.commit()
    bodies, raws = _collect(alice)
    _assert_no_answer_data(bodies, raws, _seed_explanations(seeded))
    types = {q["type"] for b in bodies if isinstance(b, list) for q in b if isinstance(q, dict) and "type" in q}
    assert {"listening", "image_selection"} <= types


def test_forbidden_key_scan_detects_leaks(alice):
    """Guard against a vacuous scanner: it must flag a leaky payload."""
    leaky = {"options": [{"id": UNKNOWN, "text": "x", "is_correct": True}]}
    assert any(k in FORBIDDEN_KEYS for _, k, _ in walk(leaky))
    with pytest.raises(AssertionError):
        _assert_no_answer_data([leaky], [json.dumps(leaky)], ["zzz"])


def test_no_user_fields_in_content_responses(alice):
    bodies, raws = _collect(alice)
    for body in bodies:
        for path, key, _ in walk(body):
            # "name" is legitimate only inside the spec'd language object {code, name, native_name}
            if key == "name" and path.endswith("/language"):
                continue
            # "status" is legitimate only as the unit's lock status (added in Feature 05), never as an account field
            if key == "status" and ("units[" in path or path == "") and "/user" not in path:
                continue
            assert key not in {"google_sub", "role", "email", "name", "picture", "status", "user_id"}, (path, key)
    for text in raws:
        for needle in ("google-sub-alice", "alice@example.com", "google_sub", '"role"', "learner"):
            assert needle not in text, needle


# --- 8. read-only / unknown endpoints --------------------------------------------------------------

def test_content_endpoints_are_read_only(alice):
    unit = greetings_unit(alice)
    course, section, _ = structure(alice)
    paths = content_paths(course["id"], section["id"], unit["id"])
    for path in paths:
        for method in ("post", "put", "patch", "delete"):
            response = getattr(alice, method)(path, **({} if method == "delete" else {"json": {}}))
            assert response.status_code == 405, (method, path, response.status_code)


def test_no_sentence_or_per_unit_vocabulary_endpoints(alice):
    # GET /vocabulary exists since Feature 05 (the learner's encountered words); the others still must not.
    unit = greetings_unit(alice)
    for path in ("/sentences", f"/vocabulary/{UNKNOWN}", f"/sentences/{UNKNOWN}",
                 f"/units/{unit['id']}/vocabulary", f"/units/{unit['id']}/sentences"):
        assert alice.get(path).status_code in (404, 405), path
    assert alice.get("/vocabulary").status_code == 200


def test_reads_do_not_modify_the_database(alice, seeded):
    def snapshot():
        with seeded() as db:
            return (
                sorted((str(o.id), o.text, o.is_correct, o.correct_position, o.match_key, o.side) for o in db.scalars(select(QuestionOption))),
                sorted((str(q.id), q.is_published, q.sort_order) for q in db.scalars(select(Question))),
            )
    before = snapshot()
    _collect(alice)
    assert snapshot() == before
