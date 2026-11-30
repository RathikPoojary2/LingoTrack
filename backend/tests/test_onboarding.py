"""Onboarding tests (MOCKED Google verification, isolated SQLite database)."""
from datetime import datetime, timedelta, timezone

import jwt
import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.core.config import get_settings
from app.models.learning_settings import UserLearningSettings
from app.models.user import User
from tests.auth_fixtures import client, session_factory, verifier  # noqa: F401


def _login(client, credential="alice-token"):
    return client.post("/auth/google", json={"credential": credential})


def _login_as(client, credential):
    client.cookies.clear()
    return _login(client, credential)


def _set_session(client, token):
    client.cookies.clear()
    client.cookies.set(get_settings().session_cookie_name, token)


def _post(client, iface="en", learn="de", **extra):
    return client.post("/onboarding", json={"interface_language": iface, "learning_language": learn, **extra})


def _put(client, iface, learn, **extra):
    return client.put("/onboarding/languages", json={"interface_language": iface, "learning_language": learn, **extra})


def _row(session_factory, email="alice@example.com"):
    with session_factory() as db:
        user = db.scalar(select(User).where(User.email == email))
        return db.get(UserLearningSettings, user.id)


def _rows(session_factory):
    with session_factory() as db:
        return list(db.scalars(select(UserLearningSettings)))


def _roles(session_factory):
    with session_factory() as db:
        return [u.role for u in db.scalars(select(User))]


# --- 2. success ------------------------------------------------------------

def test_post_en_to_de_defaults_level_a1_and_returns_201(client, session_factory):
    _login(client)
    response = _post(client)
    assert response.status_code == 201
    body = response.json()
    assert body["level"] == "A1"
    assert body["interface_language"]["code"] == "en"
    assert body["learning_language"]["code"] == "de"
    assert {"code", "name", "native_name"} <= set(body["interface_language"])
    assert "created_at" in body and "updated_at" in body
    row = _row(session_factory)
    assert (row.interface_language_code, row.learning_language_code, row.level) == ("en", "de", "A1")


def test_post_with_explicit_level_stores_it(client, session_factory):
    _login(client)
    response = _post(client, level="B2")
    assert response.status_code == 201
    assert response.json()["level"] == "B2"
    assert _row(session_factory).level == "B2"


@pytest.mark.parametrize("iface,learn", [("en", "de"), ("en", "es"), ("kn", "de"), ("hi", "en")])
def test_allowed_combinations_from_mvp_table(client, session_factory, iface, learn):
    _login(client)
    response = _post(client, iface, learn)
    assert response.status_code == 201, response.text
    row = _row(session_factory)
    assert (row.interface_language_code, row.learning_language_code) == (iface, learn)
    assert _roles(session_factory) == ["learner"]


def test_codes_are_case_and_whitespace_normalised(client, session_factory):
    _login(client)
    response = _post(client, "EN ", "De")
    assert response.status_code == 201, response.text
    row = _row(session_factory)
    assert (row.interface_language_code, row.learning_language_code) == ("en", "de")


# --- 3. invalid combinations ------------------------------------------------

@pytest.mark.parametrize(
    "iface,learn",
    [
        ("en", "en"),
        ("kn", "kn"),
        ("xx", "de"),
        ("en", "xx"),
        ("en", "hi"),  # Hindi is not a learning language
        ("de", "en"),  # German is not an interface language
    ],
)
def test_invalid_language_combinations_are_422_and_store_nothing(client, session_factory, iface, learn):
    _login(client)
    assert _post(client, iface, learn).status_code == 422
    assert _rows(session_factory) == []
    assert client.get("/onboarding").json()["onboarding_completed"] is False


@pytest.mark.parametrize("level", ["Z9", "a1", "", "beginner", 1])
def test_bad_level_is_422(client, session_factory, level):
    _login(client)
    assert _post(client, level=level).status_code == 422
    assert _rows(session_factory) == []


@pytest.mark.parametrize("code", ["e", "english", "e1", "en_US", "", "e n", "../"])
def test_malformed_code_is_422(client, session_factory, code):
    _login(client)
    assert _post(client, code, "de").status_code == 422
    assert _post(client, "en", code).status_code == 422
    assert _rows(session_factory) == []


def test_missing_fields_and_empty_body_are_422(client, session_factory):
    _login(client)
    assert client.post("/onboarding", json={}).status_code == 422
    assert client.post("/onboarding", json={"interface_language": "en"}).status_code == 422
    assert client.post("/onboarding", json={"learning_language": "de"}).status_code == 422
    assert _rows(session_factory) == []


@pytest.mark.parametrize("extra", [{"role": "admin"}, {"user_id": "00000000-0000-0000-0000-000000000001"}, {"is_admin": True}])
def test_extra_fields_are_rejected_and_role_stays_learner(client, session_factory, extra):
    _login(client)
    assert _post(client, **extra).status_code == 422
    assert _rows(session_factory) == []
    assert _roles(session_factory) == ["learner"]
    assert client.get("/auth/me").json()["role"] == "learner"


# --- 4. authentication --------------------------------------------------------

def _expired_token(client):
    user_id = _login(client).json()["id"]
    return jwt.encode(
        {"sub": user_id, "iat": datetime.now(timezone.utc) - timedelta(hours=2), "exp": datetime.now(timezone.utc) - timedelta(hours=1)},
        get_settings().jwt_secret.get_secret_value(),
        algorithm="HS256",
    )


def _all_three(client):
    return [
        client.get("/onboarding").status_code,
        _post(client).status_code,
        _put(client, "en", "de").status_code,
    ]


def test_onboarding_requires_session(client):
    assert _all_three(client) == [401, 401, 401]


def test_onboarding_rejects_garbage_cookie(client):
    _set_session(client, "garbage")
    assert _all_three(client) == [401, 401, 401]


def test_onboarding_rejects_expired_token(client, session_factory):
    token = _expired_token(client)
    _set_session(client, token)
    assert _all_three(client) == [401, 401, 401]
    assert _rows(session_factory) == []


def test_disabled_user_gets_403_on_onboarding(client, session_factory):
    _login(client)
    with session_factory() as db:
        user = db.scalar(select(User))
        user.status = "disabled"
        db.commit()
    assert _all_three(client) == [403, 403, 403]
    assert _rows(session_factory) == []


# --- 5. ownership / isolation ---------------------------------------------------

def test_each_user_only_sees_their_own_onboarding(client):
    _login(client, "alice-token")
    assert _post(client, "en", "de", level="B1").status_code == 201
    _login_as(client, "bob-token")
    assert _post(client, "kn", "es", level="A2").status_code == 201

    bob = client.get("/onboarding").json()["settings"]
    assert (bob["interface_language"]["code"], bob["learning_language"]["code"], bob["level"]) == ("kn", "es", "A2")

    _login_as(client, "alice-token")
    alice = client.get("/onboarding").json()["settings"]
    assert (alice["interface_language"]["code"], alice["learning_language"]["code"], alice["level"]) == ("en", "de", "B1")


def test_bobs_put_never_alters_alices_row(client, session_factory):
    _login(client, "alice-token")
    _post(client, "en", "de", level="B1")
    _login_as(client, "bob-token")
    _post(client, "kn", "es")
    assert _put(client, "hi", "fr", level="C1").status_code == 200

    alice = _row(session_factory, "alice@example.com")
    assert (alice.interface_language_code, alice.learning_language_code, alice.level) == ("en", "de", "B1")
    bob = _row(session_factory, "bob@example.com")
    assert (bob.interface_language_code, bob.learning_language_code, bob.level) == ("hi", "fr", "C1")


def test_bob_without_onboarding_cannot_touch_alices_settings(client, session_factory):
    _login(client, "alice-token")
    _post(client, "en", "de")
    _login_as(client, "bob-token")
    assert _put(client, "hi", "fr").status_code == 409
    assert client.get("/onboarding").json()["settings"] is None
    alice = _row(session_factory, "alice@example.com")
    assert (alice.interface_language_code, alice.learning_language_code) == ("en", "de")


def test_there_is_no_user_id_in_any_onboarding_path(client):
    alice_id = _login(client).json()["id"]
    _post(client)
    body = {"interface_language": "hi", "learning_language": "fr"}
    assert client.put(f"/onboarding/languages/{alice_id}", json=body).status_code in (404, 405)
    assert client.get(f"/onboarding/{alice_id}").status_code in (404, 405)
    assert client.put(f"/onboarding/{alice_id}", json=body).status_code in (404, 405)


# --- 6. persistence -----------------------------------------------------------

def test_new_user_starts_not_onboarded(client):
    login = _login(client).json()
    assert login["onboarding_completed"] is False
    assert client.get("/auth/me").json()["onboarding_completed"] is False
    status = client.get("/onboarding").json()
    assert status["onboarding_completed"] is False
    assert status["settings"] is None
    assert status["recommended_level"] == "A1"


def test_onboarding_survives_logout_and_new_login(client, session_factory):
    _login(client)
    created = _post(client, "hi", "ja", level="A2").json()
    assert client.get("/auth/me").json()["onboarding_completed"] is True
    assert client.post("/auth/logout").status_code == 204
    assert client.get("/onboarding").status_code == 401

    client.cookies.clear()
    relogin = _login(client).json()
    assert relogin["onboarding_completed"] is True

    me = client.get("/auth/me").json()
    assert me["onboarding_completed"] is True
    status = client.get("/onboarding").json()
    assert status["onboarding_completed"] is True
    settings = status["settings"]
    assert settings["interface_language"]["code"] == "hi"
    assert settings["learning_language"]["code"] == "ja"
    assert settings["level"] == "A2"
    assert settings["created_at"] == created["created_at"]

    row = _row(session_factory)
    assert (row.interface_language_code, row.learning_language_code, row.level) == ("hi", "ja", "A2")


# --- 7. double submit / update ---------------------------------------------------

def test_second_post_is_409_and_keeps_original_values(client, session_factory):
    _login(client)
    assert _post(client, "en", "de", level="B1").status_code == 201
    assert _post(client, "hi", "fr", level="C2").status_code == 409
    row = _row(session_factory)
    assert (row.interface_language_code, row.learning_language_code, row.level) == ("en", "de", "B1")
    assert len(_rows(session_factory)) == 1


def test_put_before_onboarding_is_409(client, session_factory):
    _login(client)
    assert _put(client, "en", "de").status_code == 409
    assert _rows(session_factory) == []


def test_put_after_onboarding_updates_languages_and_level(client, session_factory):
    _login(client)
    created = _post(client, "en", "de", level="A1").json()
    response = _put(client, "kn", "fr", level="B2")
    assert response.status_code == 200
    body = response.json()
    assert (body["interface_language"]["code"], body["learning_language"]["code"], body["level"]) == ("kn", "fr", "B2")
    assert datetime.fromisoformat(body["updated_at"]) >= datetime.fromisoformat(body["created_at"])
    assert body["created_at"] == created["created_at"]
    row = _row(session_factory)
    assert (row.interface_language_code, row.learning_language_code, row.level) == ("kn", "fr", "B2")


def test_put_without_level_keeps_current_level(client, session_factory):
    _login(client)
    _post(client, "en", "de", level="C1")
    response = _put(client, "hi", "es")
    assert response.status_code == 200
    assert response.json()["level"] == "C1"
    assert _row(session_factory).level == "C1"


@pytest.mark.parametrize(
    "iface,learn,extra",
    [("en", "en", {}), ("kn", "kn", {}), ("xx", "de", {}), ("en", "hi", {}), ("de", "en", {}), ("hi", "fr", {"level": "Z9"})],
)
def test_invalid_put_is_422_and_stored_values_unchanged(client, session_factory, iface, learn, extra):
    _login(client)
    _post(client, "en", "de", level="B1")
    assert _put(client, iface, learn, **extra).status_code == 422
    row = _row(session_factory)
    assert (row.interface_language_code, row.learning_language_code, row.level) == ("en", "de", "B1")


def test_put_extra_fields_rejected_and_role_unchanged(client, session_factory):
    _login(client)
    _post(client)
    assert _put(client, "hi", "fr", role="admin").status_code == 422
    assert _roles(session_factory) == ["learner"]


def test_inactive_language_cannot_be_chosen(client, session_factory):
    from app.models.language import Language

    with session_factory() as db:
        db.get(Language, "de").is_active = False
        db.commit()
    _login(client)
    assert _post(client, "en", "de").status_code == 422
    assert _rows(session_factory) == []


# --- 8. database constraints ------------------------------------------------------

def _make_user(session_factory):
    with session_factory() as db:
        user = User(google_sub="db-sub", email="db@example.com", name="Db")
        db.add(user)
        db.commit()
        return user.id


def test_db_rejects_equal_languages(session_factory):
    user_id = _make_user(session_factory)
    with session_factory() as db:
        db.add(UserLearningSettings(user_id=user_id, interface_language_code="en", learning_language_code="en", level="A1"))
        with pytest.raises(IntegrityError):
            db.commit()


def test_db_rejects_invalid_level(session_factory):
    user_id = _make_user(session_factory)
    with session_factory() as db:
        db.add(UserLearningSettings(user_id=user_id, interface_language_code="en", learning_language_code="de", level="Z9"))
        with pytest.raises(IntegrityError):
            db.commit()


def test_db_rejects_second_row_for_same_user(session_factory):
    user_id = _make_user(session_factory)
    with session_factory() as db:
        db.add(UserLearningSettings(user_id=user_id, interface_language_code="en", learning_language_code="de", level="A1"))
        db.commit()
    with session_factory() as db:
        db.add(UserLearningSettings(user_id=user_id, interface_language_code="en", learning_language_code="fr", level="A1"))
        with pytest.raises(IntegrityError):
            db.commit()


# --- 9. admin safety ---------------------------------------------------------------

def test_onboarding_calls_never_change_user_role(client, session_factory):
    _login(client)
    assert _roles(session_factory) == ["learner"]
    _post(client)
    assert _roles(session_factory) == ["learner"]
    _put(client, "hi", "fr", level="C2")
    assert _roles(session_factory) == ["learner"]
    client.get("/onboarding")
    assert _roles(session_factory) == ["learner"]
    assert client.get("/auth/me").json()["role"] == "learner"
