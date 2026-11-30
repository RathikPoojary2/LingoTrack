"""Admin authorization (mvp section 20, CLAUDE.md "check the role server-side on every /admin/* endpoint").

Every admin operation found in the OpenAPI schema is exercised, so a future admin route that forgets the role check
fails here. MOCKED: SQLite and a fake Google verifier.
"""
import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest
from sqlalchemy import select

from app.core.config import get_settings
from app.models.user import User
from tests.admin_fixtures import as_admin, as_learner, set_role, user_id
from tests.content_fixtures import client, login, seeded, session_factory, verifier  # noqa: F401

METHODS = ("get", "post", "put", "patch", "delete")


def admin_operations(client):
    paths = client.app.openapi()["paths"]
    return [(method.upper(), path) for path, ops in paths.items() if path.startswith("/admin") for method in ops if method in METHODS]


def url(path):
    out = path
    for name in ("user_id", "course_id", "section_id", "unit_id", "vocabulary_id", "sentence_id", "question_id"):
        out = out.replace("{" + name + "}", str(uuid.uuid4()))
    return out.replace("{code}", "de")


def call(client, method, path):
    kwargs = {"json": {}} if method in ("POST", "PUT", "PATCH") else {}
    return client.request(method, url(path), **kwargs)


def test_the_admin_surface_is_what_we_expect(client):
    ops = admin_operations(client)
    assert len(ops) >= 24
    assert not [o for o in ops if o[0] == "DELETE"]  # content is retired by unpublishing, never deleted
    assert {"/admin/users", "/admin/languages", "/admin/courses", "/admin/questions", "/admin/overview", "/admin/analytics"} <= {p for _, p in ops}


def test_every_admin_operation_requires_a_session(client, seeded):
    for method, path in admin_operations(client):
        response = call(client, method, path)
        assert response.status_code == 401, (method, path, response.status_code)


def test_every_admin_operation_is_forbidden_to_learners(client, seeded):
    as_learner(client)
    for method, path in admin_operations(client):
        response = call(client, method, path)
        assert response.status_code == 403 and response.json()["detail"] == "Admin access required", (method, path)


def test_a_not_yet_onboarded_learner_is_also_forbidden(client, seeded):
    as_learner(client, "bob-token", onboarded=False)
    assert {call(client, m, p).status_code for m, p in admin_operations(client)} == {403}


def test_a_forged_role_claim_in_the_token_grants_nothing(client, seeded):
    as_learner(client)
    settings = get_settings()
    now = datetime.now(timezone.utc)
    forged = jwt.encode({"sub": user_id(seeded, "google-sub-bob"), "role": "admin", "is_admin": True, "iat": now, "exp": now + timedelta(minutes=5)},
                        settings.jwt_secret.get_secret_value(), algorithm="HS256")
    client.cookies.clear()
    client.cookies.set(settings.session_cookie_name, forged)
    assert client.get("/admin/users").status_code == 403


def test_a_token_for_an_unknown_user_or_signed_with_another_key_is_unauthenticated(client, seeded):
    settings = get_settings()
    now = datetime.now(timezone.utc)
    claims = {"sub": str(uuid.uuid4()), "iat": now, "exp": now + timedelta(minutes=5)}
    for token in (jwt.encode(claims, settings.jwt_secret.get_secret_value(), algorithm="HS256"), jwt.encode(claims, "x" * 40, algorithm="HS256"), "garbage"):
        client.cookies.clear()
        client.cookies.set(settings.session_cookie_name, token)
        assert client.get("/admin/users").status_code == 401


def test_a_disabled_admin_is_refused(client, seeded):
    as_admin(client, seeded)
    assert client.get("/admin/users").status_code == 200
    set_role(seeded, "google-sub-alice", "admin", status="disabled")
    response = client.get("/admin/users")
    assert response.status_code == 403 and response.json()["detail"] == "Account disabled"


def test_the_role_is_read_from_the_database_on_every_request(client, seeded):
    as_admin(client, seeded)
    assert client.get("/admin/overview").status_code == 200
    set_role(seeded, "google-sub-alice", "learner")  # demoted while the session cookie is still valid
    assert client.get("/admin/overview").status_code == 403


def test_signing_in_with_google_never_creates_an_admin(client, seeded, session_factory):
    login(client, "alice-token")
    with session_factory() as db:
        assert db.scalar(select(User.role).where(User.google_sub == "google-sub-alice")) == "learner"
    assert client.get("/admin/users").status_code == 403


def test_an_admin_passes_the_role_check_on_every_operation(client, seeded):
    as_admin(client, seeded)
    for method, path in admin_operations(client):
        assert call(client, method, path).status_code not in (401, 403), (method, path)


def test_an_admin_is_still_an_ordinary_user_on_learner_endpoints_without_onboarding(client, seeded):
    as_admin(client, seeded)
    assert client.get("/dashboard").status_code == 403  # admin role does not bypass the onboarding rule
