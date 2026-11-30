"""Admin course management: courses, sections, units, vocabulary, sentences. MOCKED: SQLite and a fake Google verifier."""
import uuid

import pytest
from sqlalchemy import func, select

from app.models.course import Course, Unit
from app.models.question import Question
from app.models.vocabulary import Vocabulary
from app.seed.content_data import UNITS
from tests.admin_fixtures import as_admin, as_learner, user_id
from tests.content_fixtures import client, login, onboard, seeded, session_factory, verifier  # noqa: F401
from tests.progress_helpers import challenge_body, questions_of, unit_id_of
from tests.test_progress_security import challenge, pass_unit, start


@pytest.fixture
def admin(client, seeded):
    return as_admin(client, seeded)


def course_body(**override):
    body = {"slug": "de-a2", "language_code": "de", "level": "A2", "title": "German for Beginners (A2)", "description": "Next steps"}
    body.update(override)
    return body


def course_id(client, slug="de-a1"):
    return next(c["id"] for c in client.get("/admin/courses").json() if c["slug"] == slug)


def first_section(client, cid=None):
    return client.get(f"/admin/courses/{cid or course_id(client)}").json()["sections"][0]


# --- courses -------------------------------------------------------------------------------------------------------------

def test_list_and_tree_show_every_course_with_counts(admin):
    courses = admin.get("/admin/courses").json()
    assert [(c["slug"], c["is_published"], c["sections_count"], c["units_count"]) for c in courses] == [("de-a1", True, 1, 3)]
    tree = admin.get(f"/admin/courses/{courses[0]['id']}").json()
    units = {u["slug"]: u for s in tree["sections"] for u in s["units"]}
    assert set(units) == {"greetings", "introductions", "people-and-family"}
    for spec in UNITS:
        u = units[spec.slug]
        assert (u["vocabulary_count"], u["sentences_count"], u["questions_total"]) == (len(spec.vocabulary), len(spec.sentences), len(spec.questions))
        assert u["questions_published"] == sum(1 for q in spec.questions if q.is_published) and u["pass_threshold_percent"] == 70


def test_create_a_course_starts_unpublished(admin):
    created = admin.post("/admin/courses", json=course_body())
    assert created.status_code == 201
    body = created.json()
    assert body["is_published"] is False and body["sections_count"] == 0 and body["units_count"] == 0 and body["level"] == "A2"
    assert "de-a2" not in {c["slug"] for c in admin.get("/courses").json()} if admin.get("/courses").status_code == 200 else True


@pytest.mark.parametrize("override, code", [
    ({"slug": "de-a1"}, 409), ({"slug": "De A2"}, 422), ({"slug": "-bad"}, 422), ({"slug": ""}, 422),
    ({"language_code": "hi"}, 422), ({"language_code": "zz"}, 422), ({"language_code": "DE"}, 422), ({"level": "A0"}, 422), ({"title": ""}, 422),
    ({"surprise": 1}, 422), ({"is_published": "yes"}, 422),
])
def test_course_creation_validation(admin, override, code):
    assert admin.post("/admin/courses", json=course_body(**override)).status_code == code


def test_editing_and_unpublishing_a_course_changes_what_learners_see(client, seeded):
    onboard(client, "bob-token", unlock_all=False)
    assert client.get("/progress").json()["courses"][0]["units_total"] == 3
    as_admin(client, seeded)
    cid = course_id(client)
    assert client.put(f"/admin/courses/{cid}", json={"is_published": False}).json()["is_published"] is False
    login(client, "bob-token")
    assert client.get("/progress").json()["courses"] == []
    as_admin(client, seeded)
    updated = client.put(f"/admin/courses/{cid}", json={"is_published": True, "title": "Renamed", "description": None}).json()
    assert updated["title"] == "Renamed" and updated["description"] is None and updated["is_published"] is True
    login(client, "bob-token")
    assert client.get("/progress").json()["courses"][0]["title"] == "Renamed"


def test_course_update_validation(admin):
    cid = course_id(admin)
    for bad in ({"title": None}, {"slug": "new"}, {"level": "Z9"}, {"language_code": "hi"}, {"is_published": None}):
        assert admin.put(f"/admin/courses/{cid}", json=bad).status_code == 422
    assert admin.put(f"/admin/courses/{uuid.uuid4()}", json={"title": "x"}).status_code == 404
    assert admin.get(f"/admin/courses/{uuid.uuid4()}").status_code == 404
    assert admin.put("/admin/courses/not-a-uuid", json={"title": "x"}).status_code == 422


# --- sections and units -----------------------------------------------------------------------------------------------------

def test_sections_and_units_get_the_next_position_and_reject_duplicates(admin):
    cid = admin.post("/admin/courses", json=course_body()).json()["id"]
    s1 = admin.post(f"/admin/courses/{cid}/sections", json={"slug": "everyday", "title": "Everyday Life", "goal": "Talk about routines"})
    assert s1.status_code == 201 and s1.json()["sort_order"] == 1 and s1.json()["is_published"] is False and s1.json()["units"] == []
    assert admin.post(f"/admin/courses/{cid}/sections", json={"slug": "travel", "title": "Travel"}).json()["sort_order"] == 2
    assert admin.post(f"/admin/courses/{cid}/sections", json={"slug": "everyday", "title": "Dup"}).status_code == 409
    assert admin.post(f"/admin/courses/{cid}/sections", json={"slug": "other", "title": "Clash", "sort_order": 1}).status_code == 409
    sid = s1.json()["id"]
    u1 = admin.post(f"/admin/sections/{sid}/units", json={"slug": "food", "title": "Food", "goal": "Order food", "intro": "Learn food words"})
    assert u1.status_code == 201 and u1.json()["sort_order"] == 1 and u1.json()["pass_threshold_percent"] == 70 and u1.json()["is_published"] is False
    assert admin.post(f"/admin/sections/{sid}/units", json={"slug": "home", "title": "Home"}).json()["sort_order"] == 2
    assert admin.post(f"/admin/sections/{sid}/units", json={"slug": "food", "title": "Dup"}).status_code == 409
    assert admin.put(f"/admin/sections/{sid}", json={"title": "Daily life", "is_published": True}).json()["title"] == "Daily life"
    assert admin.put(f"/admin/units/{u1.json()['id']}", json={"sort_order": 2}).status_code == 409  # position already taken


@pytest.mark.parametrize("body", [
    {"slug": "x", "title": "X", "pass_threshold_percent": 0}, {"slug": "x", "title": "X", "pass_threshold_percent": 101},
    {"slug": "x", "title": "X", "sort_order": 0}, {"slug": "Bad Slug", "title": "X"}, {"slug": "x"}, {"slug": "x", "title": "X", "extra": 1},
    {"slug": "x", "title": "X", "illustration_ref": ""},
])
def test_unit_validation(admin, body):
    assert admin.post(f"/admin/sections/{first_section(admin)['id']}/units", json=body).status_code == 422


def test_unknown_parents_are_404(admin):
    assert admin.post(f"/admin/courses/{uuid.uuid4()}/sections", json={"slug": "a", "title": "A"}).status_code == 404
    assert admin.post(f"/admin/sections/{uuid.uuid4()}/units", json={"slug": "a", "title": "A"}).status_code == 404
    assert admin.put(f"/admin/units/{uuid.uuid4()}", json={"title": "A"}).status_code == 404
    assert admin.get(f"/admin/units/{uuid.uuid4()}/vocabulary").status_code == 404


def test_changing_the_pass_threshold_applies_to_new_attempts_and_never_revokes_a_pass(client, seeded):
    onboard(client, "bob-token", unlock_all=False)
    start(client, seeded, "greetings")
    assert challenge(client, seeded, "greetings", correct_count=4).json()["passed"] is True  # 4 of 5 passes at 70%
    as_admin(client, seeded)
    unit = unit_id_of(seeded, "greetings")
    assert admin_unit_threshold(client, unit, 100)["pass_threshold_percent"] == 100
    login(client, "bob-token")
    retake = challenge(client, seeded, "greetings", correct_count=4).json()
    assert retake["passed"] is False and retake["pass_threshold_percent"] == 100  # the new rule applies to the new attempt
    greetings = next(u for c in client.get("/progress").json()["courses"] for u in c["units"] if u["slug"] == "greetings")
    assert greetings["passed"] is True and greetings["status"] == "completed"  # the earlier pass is permanent


def admin_unit_threshold(client, unit_id, value):
    return client.put(f"/admin/units/{unit_id}", json={"pass_threshold_percent": value}).json()


def test_new_published_content_reaches_learners_through_the_existing_endpoints(client, seeded):
    onboard(client, "bob-token", unlock_all=True)  # every A1 unit passed
    as_admin(client, seeded)
    cid = client.post("/admin/courses", json=course_body(is_published=True)).json()["id"]
    sid = client.post(f"/admin/courses/{cid}/sections", json={"slug": "s1", "title": "S1", "is_published": True}).json()["id"]
    uid = client.post(f"/admin/sections/{sid}/units", json={"slug": "a2-unit", "title": "A2 Unit", "is_published": True}).json()["id"]
    login(client, "bob-token")
    path = {u["slug"]: u["status"] for c in client.get("/progress").json()["courses"] for u in c["units"]}
    assert path["a2-unit"] == "available"  # follows the last A1 unit in the single path
    as_admin(client, seeded)
    client.put(f"/admin/units/{uid}", json={"is_published": False})
    login(client, "bob-token")
    assert "a2-unit" not in {u["slug"] for c in client.get("/progress").json()["courses"] for u in c["units"]}


# --- vocabulary ----------------------------------------------------------------------------------------------------------------

def test_vocabulary_lists_meanings_and_creates_words_with_an_english_fallback(client, seeded):
    onboard(client, "bob-token", unlock_all=False)
    start(client, seeded, "greetings")
    as_admin(client, seeded)
    unit = unit_id_of(seeded, "greetings")
    words = client.get(f"/admin/units/{unit}/vocabulary").json()
    assert len(words) == 8 and words[0]["word"] == "Hallo" and words[0]["meanings"] == {"en": "Hello"}
    created = client.post(f"/admin/units/{unit}/vocabulary", json={"word": "Servus", "pronunciation": "[ˈzɛʁvʊs]", "meanings": {"en": "Hi (regional)", "hi": "नमस्ते"}})
    assert created.status_code == 201 and created.json()["sort_order"] == 9 and created.json()["meanings"]["hi"] == "नमस्ते"
    login(client, "bob-token")
    assert "Servus" in {w["word"] for w in client.get(f"/units/{unit}").json()["vocabulary"]}


@pytest.mark.parametrize("body, code", [
    ({"word": "Neu", "meanings": {"hi": "x"}}, 422), ({"word": "Neu", "meanings": {}}, 422), ({"word": "Neu"}, 422),
    ({"word": "Neu", "meanings": {"en": ""}}, 422), ({"word": "Neu", "meanings": {"zz": "x", "en": "x"}}, 422),
    ({"word": "Neu", "meanings": {"EN": "x"}}, 422), ({"word": "Hallo", "meanings": {"en": "dup"}}, 409), ({"word": "", "meanings": {"en": "x"}}, 422),
    ({"word": "Neu", "meanings": {"en": "x"}, "sort_order": 1}, 409), ({"word": "Neu", "meanings": {"en": "x"}, "extra": 1}, 422),
])
def test_vocabulary_creation_validation(admin, seeded, body, code):
    assert admin.post(f"/admin/units/{unit_id_of(seeded, 'greetings')}/vocabulary", json=body).status_code == code


def test_vocabulary_update_adds_and_replaces_meanings_and_keeps_the_rest(admin, seeded):
    unit = unit_id_of(seeded, "greetings")
    word = next(w for w in admin.get(f"/admin/units/{unit}/vocabulary").json() if w["word"] == "Danke")
    updated = admin.put(f"/admin/vocabulary/{word['id']}", json={"meanings": {"hi": "धन्यवाद", "en": "Thanks"}, "audio_ref": "audio/danke.mp3"}).json()
    assert updated["meanings"] == {"en": "Thanks", "hi": "धन्यवाद"} and updated["audio_ref"] == "audio/danke.mp3" and updated["word"] == "Danke"
    assert admin.put(f"/admin/vocabulary/{word['id']}", json={"audio_ref": None}).json()["audio_ref"] is None
    assert admin.put(f"/admin/vocabulary/{word['id']}", json={"word": "Hallo"}).status_code == 409
    assert admin.put(f"/admin/vocabulary/{word['id']}", json={"word": None}).status_code == 422
    assert admin.put(f"/admin/vocabulary/{word['id']}", json={"meanings": {"zz": "x"}}).status_code == 422
    assert admin.put(f"/admin/vocabulary/{uuid.uuid4()}", json={"word": "x"}).status_code == 404


def test_sentences(admin, seeded):
    unit = unit_id_of(seeded, "greetings")
    assert len(admin.get(f"/admin/units/{unit}/sentences").json()) == 5
    created = admin.post(f"/admin/units/{unit}/sentences", json={"text": "Guten Abend, Max!", "translations": {"en": "Good evening, Max!"}})
    assert created.status_code == 201 and created.json()["sort_order"] == 6
    sid = created.json()["id"]
    assert admin.put(f"/admin/sentences/{sid}", json={"translations": {"hi": "शुभ संध्या, मैक्स!"}, "audio_ref": "a.mp3"}).json()["translations"] == {"en": "Good evening, Max!", "hi": "शुभ संध्या, मैक्स!"}
    for bad in ({"text": "x", "translations": {"hi": "x"}}, {"text": "", "translations": {"en": "x"}}, {"text": "x", "translations": {"zz": "x", "en": "x"}}):
        assert admin.post(f"/admin/units/{unit}/sentences", json=bad).status_code == 422
    assert admin.post(f"/admin/units/{unit}/sentences", json={"text": "x", "sort_order": 1, "translations": {"en": "x"}}).status_code == 409
    assert admin.put(f"/admin/sentences/{uuid.uuid4()}", json={"text": "x"}).status_code == 404


def test_there_is_no_delete_and_history_is_protected(admin):
    cid = course_id(admin)
    for path in (f"/admin/courses/{cid}", f"/admin/units/{uuid.uuid4()}", f"/admin/questions/{uuid.uuid4()}", f"/admin/vocabulary/{uuid.uuid4()}"):
        assert admin.delete(path).status_code == 405
