"""Admin user and language management. MOCKED: SQLite and a fake Google verifier."""
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.models.course import Course
from app.models.language import Language
from app.models.progress import ChallengeAttempt
from tests.admin_fixtures import as_admin, as_learner, set_role, user_id
from tests.content_fixtures import client, login, onboard, seeded, session_factory, verifier  # noqa: F401
from tests.progress_helpers import questions_of, unit_id_of
from tests.test_progress_security import pass_unit, start
from tests.test_revision import answer, put_answer, uid


def two_users(client, seeded):
    """Bob is a learner with some progress; Alice is the admin (client ends signed in as Alice)."""
    onboard(client, "bob-token", unlock_all=False)
    start(client, seeded, "greetings")
    answer(client, questions_of(seeded, "greetings", challenge=False)[0], True)
    as_admin(client, seeded)
    return user_id(seeded, "google-sub-bob")


# --- users ------------------------------------------------------------------------------------------------------

def test_list_users_shows_learning_figures_computed_from_stored_data(client, seeded):
    bob = two_users(client, seeded)
    page = client.get("/admin/users").json()
    assert page["total"] == 1 and page["limit"] == 25 and page["offset"] == 0  # Bob only: the admin is not listed
    row = next(u for u in page["items"] if u["id"] == bob)
    assert set(row) == {"id", "name", "email", "role", "status", "onboarding_completed", "interface_language", "learning_language", "level",
                        "xp_total", "current_streak", "longest_streak", "units_completed", "created_at", "last_active_at"}
    assert (row["name"], row["role"], row["status"], row["level"]) == ("Bob", "learner", "active", "A1")
    assert row["xp_total"] == 10 and row["current_streak"] == 1 and row["longest_streak"] == 1 and row["units_completed"] == 0
    assert row["interface_language"]["code"] == "en" and row["learning_language"]["code"] == "de"
    assert all(u["role"] == "learner" for u in page["items"])
    assert not any(u["name"] == "Alice" for u in page["items"])  # the signed-in admin's own details are not shown either


def test_admin_accounts_are_never_shown_in_the_users_section(client, seeded):
    bob = two_users(client, seeded)
    alice = user_id(seeded, "google-sub-alice")
    assert [u["id"] for u in client.get("/admin/users").json()["items"]] == [bob]
    assert client.get("/admin/users", params={"q": "alice"}).json()["total"] == 0  # not even by searching for the admin
    assert client.get("/admin/users", params={"role": "admin"}).json()["total"] == 0
    assert client.get(f"/admin/users/{alice}").status_code == 404 and client.get(f"/admin/users/{alice}").json()["detail"] == "User not found"
    other_admin = set_role(seeded, "google-sub-bob", "admin")  # a second admin is hidden as well, and cannot be changed here
    assert client.get(f"/admin/users/{other_admin}").status_code == 404
    assert client.patch(f"/admin/users/{other_admin}/status", json={"status": "disabled"}).status_code == 404
    assert client.get("/admin/users").json()["total"] == 0


def test_user_responses_never_contain_secrets(client, seeded):
    bob = two_users(client, seeded)
    text = client.get("/admin/users").text + client.get(f"/admin/users/{bob}").text
    for secret in ("google-sub", "google_sub", "jwt", "token", "password"):
        assert secret not in text.lower()


def test_search_filters_and_paging(client, seeded):
    two_users(client, seeded)
    assert [u["name"] for u in client.get("/admin/users", params={"q": "bob"}).json()["items"]] == ["Bob"]
    assert client.get("/admin/users", params={"q": "ALICE@EXAMPLE"}).json()["total"] == 0  # Alice is the admin: not listed
    assert client.get("/admin/users", params={"q": "nobody"}).json() == {"items": [], "total": 0, "limit": 25, "offset": 0}
    assert client.get("/admin/users", params={"q": "%"}).json()["total"] == 0  # LIKE wildcards are escaped
    assert client.get("/admin/users", params={"role": "admin"}).json()["total"] == 0
    assert client.get("/admin/users", params={"status": "disabled"}).json()["total"] == 0
    first = client.get("/admin/users", params={"limit": 1}).json()
    second = client.get("/admin/users", params={"limit": 1, "offset": 1}).json()
    assert first["total"] == second["total"] == 1 and len(first["items"]) == 1 and second["items"] == []  # one learner: the second page is empty
    for bad in ({"limit": 0}, {"limit": 101}, {"offset": -1}, {"status": "banned"}, {"role": "root"}, {"q": "x" * 101}):
        assert client.get("/admin/users", params=bad).status_code == 422


def test_user_detail_includes_progress(client, seeded):
    bob = two_users(client, seeded)
    detail = client.get(f"/admin/users/{bob}").json()
    assert detail["daily_goal_xp"] == 20 and detail["words_encountered"] == 8 and detail["words_mastered"] == 0
    assert detail["answers_total"] == 1 and detail["achievements_earned"] >= 1
    assert detail["course_progress"] == {"units_completed": 0, "units_total": 3, "percent": 0}
    assert client.get(f"/admin/users/{uuid.uuid4()}").json()["detail"] == "User not found"
    assert client.get("/admin/users/not-a-uuid").status_code == 422


def test_streak_and_units_in_the_list_come_from_stored_rows(client, seeded):
    two_users(client, seeded)
    bob = uid(seeded, "google-sub-bob")
    p2 = questions_of(seeded, "greetings", challenge=False)[1]
    now = datetime.now(timezone.utc)
    put_answer(seeded, bob, p2, now - timedelta(days=1))
    put_answer(seeded, bob, p2, now - timedelta(days=2))
    row = next(u for u in client.get("/admin/users", params={"q": "bob"}).json()["items"])
    assert row["current_streak"] == 3 and row["longest_streak"] == 3


def test_disabling_a_learner_blocks_the_session_and_sign_in_and_enabling_restores_it(client, seeded):
    bob = two_users(client, seeded)
    response = client.patch(f"/admin/users/{bob}/status", json={"status": "disabled"})
    assert response.status_code == 200 and response.json()["status"] == "disabled"
    assert client.patch(f"/admin/users/{bob}/status", json={"status": "disabled"}).status_code == 200  # idempotent
    login_response = client.post("/auth/google", json={"credential": "bob-token"})
    assert login_response.status_code == 403 and login_response.json()["detail"] == "Account disabled"
    assert client.get("/admin/users", params={"status": "disabled"}).json()["total"] == 1
    client.cookies.clear()
    # Bob's old session cookie would also be refused; re-enable and sign in again
    as_admin(client, seeded)
    assert client.patch(f"/admin/users/{bob}/status", json={"status": "active"}).json()["status"] == "active"
    assert client.post("/auth/google", json={"credential": "bob-token"}).status_code == 200


def test_a_disabled_learners_existing_session_stops_working(client, seeded):
    onboard(client, "bob-token", unlock_all=False)
    bob_cookie = dict(client.cookies)
    as_admin(client, seeded)
    bob = user_id(seeded, "google-sub-bob")
    client.patch(f"/admin/users/{bob}/status", json={"status": "disabled"})
    client.cookies.clear()
    client.cookies.update(bob_cookie)
    response = client.get("/dashboard")
    assert response.status_code == 403 and response.json()["detail"] == "Account disabled"


def test_status_rules(client, seeded):
    bob = two_users(client, seeded)
    me = user_id(seeded, "google-sub-alice")
    assert client.patch(f"/admin/users/{me}/status", json={"status": "disabled"}).status_code == 404  # admins (yourself included) are not in this section
    assert client.get("/admin/users", params={"status": "active"}).json()["total"] == 1  # still only Bob
    assert client.patch(f"/admin/users/{uuid.uuid4()}/status", json={"status": "disabled"}).status_code == 404
    for bad in ({"status": "banned"}, {}, {"status": "disabled", "role": "admin"}, {"role": "admin"}):
        assert client.patch(f"/admin/users/{bob}/status", json=bad).status_code == 422
    assert client.get(f"/admin/users/{bob}").json()["status"] == "active"  # nothing above changed him


def test_the_api_cannot_grant_admin(client, seeded):
    bob = two_users(client, seeded)
    assert client.patch(f"/admin/users/{bob}/status", json={"status": "active", "role": "admin"}).status_code == 422
    assert client.put(f"/admin/users/{bob}", json={"role": "admin"}).status_code == 405
    assert client.get(f"/admin/users/{bob}").json()["role"] == "learner"


# --- languages --------------------------------------------------------------------------------------------------

def test_list_languages_includes_inactive_ones_with_usage_counts(client, seeded):
    two_users(client, seeded)
    with seeded() as db:
        db.get(Language, "ja").is_active = False
        db.commit()
    body = {l["code"]: l for l in client.get("/admin/languages").json()}
    assert len(body) == 25 and body["ja"]["is_active"] is False
    assert (body["en"]["interface_users"], body["de"]["learning_users"], body["hi"]["interface_users"]) == (1, 1, 0)
    assert "ja" not in {l["code"] for l in client.get("/languages").json()}  # learners only see active languages


def test_create_a_language_and_use_it_in_onboarding(client, seeded):
    as_admin(client, seeded)
    created = client.post("/admin/languages", json={"code": "nl", "name": "Dutch", "native_name": "Nederlands", "flag": "🇳🇱",
                                                     "interface_sentence": "Ik spreek Nederlands", "is_interface_language": True, "sort_order": 60})
    assert created.status_code == 201 and created.json()["is_active"] is True and created.json()["interface_users"] == 0
    assert "nl" in {l["code"] for l in client.get("/languages").json()}
    onboard(client, "bob-token", interface="nl", learning="de", unlock_all=False)
    assert client.get("/settings").json()["interface_language"]["code"] == "nl"


@pytest.mark.parametrize("body, expected", [
    ({"code": "en", "name": "English", "native_name": "English"}, 409),
    ({"code": "xx", "name": "X", "native_name": "X", "is_interface_language": True}, 422),
    ({"code": "XX", "name": "X", "native_name": "X"}, 422),
    ({"code": "toolong", "name": "X", "native_name": "X"}, 422),
    ({"code": "xx", "name": "", "native_name": "X"}, 422),
    ({"code": "xx", "name": "X", "native_name": "X", "surprise": 1}, 422),
])
def test_language_creation_rules(client, seeded, body, expected):
    as_admin(client, seeded)
    assert client.post("/admin/languages", json=body).status_code == expected


def test_language_edit_rules(client, seeded):
    two_users(client, seeded)
    patch = lambda lang, **body: client.patch(f"/admin/languages/{lang}", json=body)
    assert patch("fr", name="Français (FR)", sort_order=135).json()["name"] == "Français (FR)"
    assert patch("fr", is_active=False).json()["is_active"] is False  # nobody uses it
    assert patch("fr", is_active=True).status_code == 200
    assert patch("en", is_active=False).status_code == 409 and patch("en", is_interface_language=False).status_code == 409  # fallback
    assert patch("de", is_learning_language=False).status_code == 409 and "learning" in patch("de", is_active=False).json()["detail"]  # Bob learns it
    assert patch("hi", is_interface_language=False).status_code == 200  # unused interface language can go
    assert patch("hi", is_interface_language=True).status_code == 200  # still has its sentence
    assert patch("fr", is_interface_language=True, interface_sentence=None).status_code == 422 or patch("fr", is_interface_language=True).status_code == 422
    assert patch("zz", name="x").status_code == 404
    assert patch("fr", code="xx").status_code == 422 and patch("fr", unknown=1).status_code == 422


def test_a_language_with_published_courses_cannot_be_switched_off(client, seeded):
    as_admin(client, seeded)
    assert "published courses" in client.patch("/admin/languages/de", json={"is_learning_language": False}).json()["detail"]
    with seeded() as db:
        db.scalar(select(Course)).is_published = False
        db.commit()
    assert client.patch("/admin/languages/de", json={"is_learning_language": False}).status_code == 200
    # ...and onboarding now refuses it
    onboard(client, "bob-token", learning="es", unlock_all=False)
    assert client.put("/onboarding/languages", json={"interface_language": "en", "learning_language": "de"}).status_code == 422


def test_english_stays_active_even_when_no_learner_uses_it(client, seeded):
    """English is the fallback for meanings and interface text: it is protected by its own rule, not only by usage."""
    as_admin(client, seeded)  # the admin is not onboarded, so nobody uses English yet
    for body in ({"is_active": False}, {"is_interface_language": False}):
        response = client.patch("/admin/languages/en", json=body)
        assert response.status_code == 409 and "fallback" in response.json()["detail"]
    assert client.patch("/admin/languages/en", json={"name": "English (UK)"}).status_code == 200
    assert {l["code"]: l for l in client.get("/admin/languages").json()}["en"]["is_active"] is True
