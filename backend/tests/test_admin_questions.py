"""Admin question management: every exercise type, validation, publishing, option-id stability, learner integration.

MOCKED: SQLite and a fake Google verifier.
"""
import copy
import uuid

import pytest
from sqlalchemy import func, select

from app.models.progress import QuestionAnswer
from app.models.question import Question, QuestionOption, QuestionVocabulary
from app.models.vocabulary import Vocabulary
from tests.admin_fixtures import as_admin
from tests.content_fixtures import client, login, onboard, seeded, session_factory, verifier  # noqa: F401
from tests.progress_helpers import challenge_body, new_id, questions_of, unit_id_of
from tests.test_progress_security import challenge, find_leaks, start


@pytest.fixture
def admin(client, seeded):
    return as_admin(client, seeded)


def opt(text, **kw):
    return {"text": text, **kw}


def valid(kind, unit, **override):
    """A valid question payload of each type."""
    bodies = {
        "multiple_choice": dict(prompt="What does 'Katze' mean?", options=[opt("cat", is_correct=True), opt("dog"), opt("bird")]),
        "image_selection": dict(prompt="Which picture shows a cat?", options=[opt("cat", is_correct=True, image_ref="img/cat.png"), opt("dog", image_ref="img/dog.png")]),
        "listening": dict(prompt="Listen and choose the word.", prompt_audio_ref="audio/katze.mp3", options=[opt("Katze", is_correct=True), opt("Hund")]),
        "drag_drop": dict(prompt="Die Katze schläft.", hint="Translate into English.", options=[opt("The", correct_position=1), opt("cat", correct_position=2),
                                                                                                opt("sleeps", correct_position=3), opt("runs")]),
        "sentence_ordering": dict(prompt="The cat sleeps.", options=[opt("Die", correct_position=1), opt("Katze", correct_position=2), opt("schläft", correct_position=3)]),
        "fill_blank": dict(prompt="Die Katze ___.", hint="The cat sleeps.", options=[opt("schläft", correct_position=1), opt("schlafen"), opt("schlafe")]),
        "matching": dict(prompt="Match the words.", options=[opt("Katze", side="left", match_key="a"), opt("cat", side="right", match_key="a"),
                                                              opt("Hund", side="left", match_key="b"), opt("dog", side="right", match_key="b")]),
    }
    return {"unit_id": unit, "type": kind, "explanation": "Because.", **bodies[kind], **override}


TYPES = ["multiple_choice", "image_selection", "listening", "drag_drop", "sentence_ordering", "fill_blank", "matching"]


def unit(seeded, slug="greetings"):
    return unit_id_of(seeded, slug)


def count_questions(seeded):
    with seeded() as db:
        return db.scalar(select(func.count()).select_from(Question))


@pytest.mark.parametrize("kind", TYPES)
def test_every_exercise_type_can_be_created_and_returns_its_answer_data(admin, seeded, kind):
    response = admin.post("/admin/questions", json=valid(kind, unit(seeded)))
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["type"] == kind and body["is_published"] is False and body["answers_count"] == 0 and body["sort_order"] == 13  # next after 12
    assert body["unit_slug"] == "greetings" and len(body["options"]) >= 2
    assert any(o["is_correct"] or o["correct_position"] or o["match_key"] for o in body["options"])  # admins see the answer data
    assert admin.get(f"/admin/questions/{body['id']}").json() == body


def test_published_creation_of_every_type_is_accepted_when_complete(admin, seeded):
    for kind in TYPES:
        assert admin.post("/admin/questions", json=valid(kind, unit(seeded), is_published=True)).status_code == 201, kind


INVALID = [
    ("no correct option", "multiple_choice", lambda b: b["options"].__setitem__(0, opt("cat")), "exactly one option must be correct"),
    ("two correct options", "multiple_choice", lambda b: b["options"].__setitem__(1, opt("dog", is_correct=True)), "exactly one option must be correct"),
    ("choice with a position", "multiple_choice", lambda b: b["options"].__setitem__(1, opt("dog", correct_position=1)), "positions, sides or match keys"),
    ("duplicate option text", "multiple_choice", lambda b: b["options"].__setitem__(1, opt("cat")), "duplicate option text"),
    ("drag_drop without a distractor", "drag_drop", lambda b: b["options"].pop(), "distractor"),
    ("drag_drop with a gap in positions", "drag_drop", lambda b: b["options"][2].update(correct_position=5), "positions"),
    ("sentence_ordering with a missing position", "sentence_ordering", lambda b: b["options"][1].update(correct_position=None), "unique position"),
    ("fill_blank without a blank", "fill_blank", lambda b: b.update(prompt="Die Katze schläft."), "___"),
    ("fill_blank without a distractor", "fill_blank", lambda b: b["options"].__delitem__(slice(1, None)) or b["options"].append(opt("x", correct_position=2)), "distractor"),
    ("matching pair without a partner", "matching", lambda b: b["options"].pop(), "match key"),
    ("matching with one pair", "matching", lambda b: b["options"].__delitem__(slice(2, None)), "at least 2 pairs"),
    ("matching with a correct flag", "matching", lambda b: b["options"][0].update(is_correct=True), "match keys only"),
    ("published listening without audio", "listening", lambda b: b.update(prompt_audio_ref=None, is_published=True), "prompt_audio_ref"),
    ("published image_selection without images", "image_selection", lambda b: (b["options"][1].update(image_ref=None), b.update(is_published=True)), "image on every option"),
]


@pytest.mark.parametrize("name, kind, mutate_body, fragment", INVALID, ids=[i[0] for i in INVALID])
def test_invalid_questions_are_rejected_with_reasons_and_nothing_is_stored(admin, seeded, name, kind, mutate_body, fragment):
    body = valid(kind, unit(seeded))
    mutate_body(body)
    before = count_questions(seeded)
    response = admin.post("/admin/questions", json=body)
    assert response.status_code == 422, response.text
    errors = response.json()["detail"]["errors"]
    assert any(fragment in e for e in errors), errors
    assert count_questions(seeded) == before


@pytest.mark.parametrize("override", [
    {"type": "essay"}, {"prompt": ""}, {"difficulty": 0}, {"difficulty": 4}, {"options": []}, {"options": [opt("only one", is_correct=True)]},
    {"unit_id": "not-a-uuid"}, {"text_language_code": "EN"}, {"is_published": "yes"}, {"surprise": 1}, {"vocabulary_ids": ["x"]},
    {"options": [opt("a", is_correct=True, side="middle"), opt("b")]}, {"options": [opt("", is_correct=True), opt("b")]},
])
def test_request_shape_is_validated(admin, seeded, override):
    assert admin.post("/admin/questions", json=valid("multiple_choice", unit(seeded), **override)).status_code == 422


def test_unknown_unit_language_and_option_ids_on_create(admin, seeded):
    assert admin.post("/admin/questions", json=valid("multiple_choice", str(uuid.uuid4()))).status_code == 404
    assert admin.post("/admin/questions", json=valid("multiple_choice", unit(seeded), text_language_code="zz")).status_code == 422
    body = valid("multiple_choice", unit(seeded))
    body["options"][0]["id"] = str(uuid.uuid4())
    assert admin.post("/admin/questions", json=body).status_code == 422


def test_vocabulary_links_must_belong_to_the_questions_unit(admin, seeded):
    with seeded() as db:
        greetings = [str(i) for i in db.scalars(select(Vocabulary.id).join(__import__("app.models.course", fromlist=["Unit"]).Unit).where(
            __import__("app.models.course", fromlist=["Unit"]).Unit.slug == "greetings"))]
        family = str(db.scalar(select(Vocabulary.id).where(Vocabulary.word == "Familie")))
    created = admin.post("/admin/questions", json=valid("multiple_choice", unit(seeded), vocabulary_ids=greetings[:2]))
    assert created.status_code == 201 and sorted(created.json()["vocabulary_ids"]) == sorted(greetings[:2])
    assert admin.post("/admin/questions", json=valid("multiple_choice", unit(seeded), vocabulary_ids=[family])).status_code == 422
    assert admin.post("/admin/questions", json=valid("multiple_choice", unit(seeded), vocabulary_ids=[greetings[0], greetings[0]])).status_code == 422
    assert admin.post("/admin/questions", json=valid("multiple_choice", unit(seeded), vocabulary_ids=[str(uuid.uuid4())])).status_code == 422


def test_replace_keeps_option_ids_updates_links_and_removes_dropped_options(admin, seeded):
    with seeded() as db:
        word = str(db.scalar(select(Vocabulary.id).where(Vocabulary.word == "Hallo")))
    created = admin.post("/admin/questions", json=valid("multiple_choice", unit(seeded), vocabulary_ids=[word])).json()
    cat, dog, bird = created["options"]
    new = valid("multiple_choice", unit(seeded), prompt="Edited prompt", explanation="New explanation", difficulty=2, is_published=True,
                options=[opt("kitten", id=cat["id"], is_correct=True), opt("dog", id=dog["id"]), opt("fish")])
    new.pop("unit_id")
    new["vocabulary_ids"] = []
    updated = admin.put(f"/admin/questions/{created['id']}", json=new)
    assert updated.status_code == 200, updated.text
    body = updated.json()
    ids = {o["id"]: o["text"] for o in body["options"]}
    assert ids[cat["id"]] == "kitten" and ids[dog["id"]] == "dog" and bird["id"] not in ids and "fish" in ids.values()  # kept, kept, dropped, added
    assert body["prompt"] == "Edited prompt" and body["difficulty"] == 2 and body["is_published"] is True and body["vocabulary_ids"] == []
    assert body["sort_order"] == created["sort_order"] and body["unit_id"] == created["unit_id"]


def test_replace_validation_leaves_the_question_untouched(admin, seeded):
    created = admin.post("/admin/questions", json=valid("multiple_choice", unit(seeded))).json()
    bad = valid("multiple_choice", unit(seeded), options=[opt("a"), opt("b")])
    bad.pop("unit_id")
    assert admin.put(f"/admin/questions/{created['id']}", json=bad).status_code == 422
    foreign = valid("multiple_choice", unit(seeded))
    foreign.pop("unit_id")
    foreign["options"][0]["id"] = str(uuid.uuid4())
    assert admin.put(f"/admin/questions/{created['id']}", json=foreign).status_code == 422
    other = admin.post("/admin/questions", json=valid("multiple_choice", unit(seeded))).json()
    stolen = valid("multiple_choice", unit(seeded))
    stolen.pop("unit_id")
    stolen["options"][0]["id"] = other["options"][0]["id"]  # an option that belongs to a different question
    assert admin.put(f"/admin/questions/{created['id']}", json=stolen).status_code == 422
    duplicate = valid("multiple_choice", unit(seeded))
    duplicate.pop("unit_id")
    duplicate["options"][0]["id"] = duplicate["options"][1]["id"] = created["options"][0]["id"]
    assert admin.put(f"/admin/questions/{created['id']}", json=duplicate).status_code == 422
    assert admin.get(f"/admin/questions/{created['id']}").json() == created
    assert admin.put(f"/admin/questions/{uuid.uuid4()}", json={**bad}).status_code == 404


def test_publishing_revalidates_and_unpublishing_always_works(admin, seeded):
    draft = valid("listening", unit(seeded), prompt_audio_ref=None)
    created = admin.post("/admin/questions", json=draft).json()
    refused = admin.patch(f"/admin/questions/{created['id']}/publish", json={"is_published": True})
    assert refused.status_code == 422 and any("prompt_audio_ref" in e for e in refused.json()["detail"]["errors"])
    fixed = {**draft, "prompt_audio_ref": "audio/ok.mp3"}
    fixed.pop("unit_id")
    assert admin.put(f"/admin/questions/{created['id']}", json=fixed).status_code == 200
    assert admin.patch(f"/admin/questions/{created['id']}/publish", json={"is_published": True}).json()["is_published"] is True
    assert admin.patch(f"/admin/questions/{created['id']}/publish", json={"is_published": True}).status_code == 200  # idempotent
    assert admin.patch(f"/admin/questions/{created['id']}/publish", json={"is_published": False}).json()["is_published"] is False
    for bad in ({}, {"is_published": "true"}, {"is_published": True, "prompt": "x"}):
        assert admin.patch(f"/admin/questions/{created['id']}/publish", json=bad).status_code == 422
    assert admin.patch(f"/admin/questions/{uuid.uuid4()}/publish", json={"is_published": True}).status_code == 404


def test_the_seeded_media_questions_cannot_be_published_without_their_media(admin, seeded):
    with seeded() as db:
        listening = db.scalar(select(Question).where(Question.type == "listening"))
        image = db.scalar(select(Question).where(Question.type == "image_selection"))
    for q in (listening, image):
        response = admin.patch(f"/admin/questions/{q.id}/publish", json={"is_published": True})
        assert response.status_code == 422, q.type
        assert admin.get(f"/admin/questions/{q.id}").json()["is_published"] is False


def test_an_admin_created_question_reaches_learners_answer_free_and_is_answerable(client, seeded):
    as_admin(client, seeded)
    created = client.post("/admin/questions", json=valid("multiple_choice", unit(seeded), is_published=True, explanation="SECRET-EXPLANATION")).json()
    login(client, "bob-token")
    onboard(client, "bob-token", unlock_all=False)
    start(client, seeded, "greetings")
    served = next(q for q in client.get(f"/units/{unit(seeded)}/questions").json() if q["id"] == created["id"])
    assert find_leaks(served) == [] and "SECRET-EXPLANATION" not in str(served) and set(served["options"][0]) == {"id", "text", "image_ref", "audio_ref", "side"}
    right = next(o["id"] for o in created["options"] if o["is_correct"])
    wrong = next(o["id"] for o in created["options"] if not o["is_correct"])
    assert client.post(f"/questions/{created['id']}/answer", json={"submission_id": new_id(), "answer": {"option_id": wrong}}).json()["result"] == "incorrect"
    ok = client.post(f"/questions/{created['id']}/answer", json={"submission_id": new_id(), "answer": {"option_id": right}}).json()
    assert ok["result"] == "correct" and ok["xp_awarded"] == 10 and ok["explanation"] == "SECRET-EXPLANATION"


def test_unpublished_admin_questions_are_invisible_to_learners(client, seeded):
    as_admin(client, seeded)
    created = client.post("/admin/questions", json=valid("multiple_choice", unit(seeded))).json()
    onboard(client, "bob-token", unlock_all=False)
    start(client, seeded, "greetings")
    assert created["id"] not in {q["id"] for q in client.get(f"/units/{unit(seeded)}/questions").json()}
    right = next(o["id"] for o in created["options"] if o["is_correct"])
    assert client.post(f"/questions/{created['id']}/answer", json={"submission_id": new_id(), "answer": {"option_id": right}}).status_code == 404


def test_adding_a_published_challenge_question_changes_what_a_new_submission_must_contain(client, seeded):
    as_admin(client, seeded)
    client.post("/admin/questions", json=valid("multiple_choice", unit(seeded), is_challenge=True, is_published=True))
    onboard(client, "bob-token", unlock_all=False)
    start(client, seeded, "greetings")
    old_set = challenge_body(questions_of(seeded, "greetings", challenge=True)[:5])  # the five challenge questions that existed before
    response = client.post(f"/units/{unit(seeded)}/challenge", json=old_set)
    assert response.status_code == 422  # the new question is missing: every published challenge question is required


def test_list_filters_search_paging_and_answer_counts(client, seeded):
    onboard(client, "bob-token", unlock_all=False)
    start(client, seeded, "greetings")
    p1 = questions_of(seeded, "greetings", challenge=False)[0]
    from tests.progress_helpers import correct_answer
    client.post(f"/questions/{p1.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(p1)})
    as_admin(client, seeded)
    everything = client.get("/admin/questions", params={"limit": 100}).json()
    assert everything["total"] == 46 and len(everything["items"]) == 46
    assert next(q for q in everything["items"] if q["id"] == str(p1.id))["answers_count"] == 1
    assert client.get("/admin/questions", params={"is_published": "false"}).json()["total"] == 4  # three listening + one image_selection
    assert client.get("/admin/questions", params={"type": "fill_blank", "is_challenge": "false"}).json()["total"] == 5
    assert client.get("/admin/questions", params={"unit_id": unit(seeded), "is_challenge": "true"}).json()["total"] == 6
    assert client.get("/admin/questions", params={"q": "guten tag"}).json()["total"] >= 1
    assert client.get("/admin/questions", params={"q": "%"}).json()["total"] == 0
    page1 = client.get("/admin/questions", params={"limit": 10}).json()
    page2 = client.get("/admin/questions", params={"limit": 10, "offset": 10}).json()
    assert not {q["id"] for q in page1["items"]} & {q["id"] for q in page2["items"]}
    for bad in ({"limit": 0}, {"limit": 101}, {"offset": -1}, {"type": "essay"}, {"unit_id": "x"}, {"is_published": "maybe"}):
        assert client.get("/admin/questions", params=bad).status_code == 422
    assert client.get(f"/admin/questions/{uuid.uuid4()}").status_code == 404


def test_the_admin_view_has_answer_data_but_only_for_admins(client, seeded):
    as_admin(client, seeded)
    q = client.get("/admin/questions", params={"limit": 1}).json()["items"][0]
    assert any(o["is_correct"] or o["correct_position"] is not None or o["match_key"] for o in q["options"])
    onboard(client, "bob-token", unlock_all=False)
    assert client.get(f"/admin/questions/{q['id']}").status_code == 403
    assert client.get(f"/units/{unit(seeded)}").status_code == 200  # learner endpoints keep their answer-free shape
