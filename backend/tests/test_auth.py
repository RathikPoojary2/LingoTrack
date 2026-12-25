"""Auth endpoint tests (MOCKED Google verification, isolated SQLite database)."""
from datetime import datetime, timedelta, timezone
import uuid

import jwt
from sqlalchemy import select

from app.api.deps import get_google_verifier
from app.core.config import get_settings
from app.core.security import create_access_token
from app.db.session import get_db
from app.main import create_app
from app.models.user import User
from tests.auth_fixtures import ALICE, client, session_factory, verifier  # noqa: F401


def _login(client, credential="alice-token"):
    return client.post("/auth/google", json={"credential": credential})


def _set_session(client, token):
    """Replace whatever session cookie the client holds (e.g. from a prior login) with `token`."""
    client.cookies.clear()
    client.cookies.set(get_settings().session_cookie_name, token)


def _users(session_factory):
    with session_factory() as db:
        return list(db.scalars(select(User)))


# --- credential rejection -------------------------------------------------

def test_invalid_credential_is_rejected(client, session_factory):
    response = _login(client, "not-a-real-token")
    assert response.status_code == 401
    assert response.json() == {"detail": "Invalid Google credential"}
    assert "set-cookie" not in response.headers
    assert _users(session_factory) == []


def test_missing_or_empty_credential_is_422(client):
    assert client.post("/auth/google", json={}).status_code == 422
    assert client.post("/auth/google", json={"credential": ""}).status_code == 422


def test_google_outage_returns_503(client, verifier):
    verifier.unavailable = True
    assert _login(client).status_code == 503


# --- user creation and repeat login ----------------------------------------

def test_new_user_is_created_as_learner_and_cookie_is_set(client, session_factory):
    response = _login(client)
    assert response.status_code == 200
    body = response.json()
    assert body["email"] == "alice@example.com"
    assert body["name"] == "Alice"
    assert body["role"] == "learner"
    assert "google_sub" not in body and "credential" not in body

    users = _users(session_factory)
    assert len(users) == 1
    assert users[0].google_sub == ALICE.sub
    assert users[0].role == "learner"
    assert users[0].status == "active"

    cookie = response.headers["set-cookie"].lower()
    assert "lingotrack_session=" in cookie
    assert "httponly" in cookie
    assert "samesite=lax" in cookie
    assert "path=/" in cookie
    assert "max-age=3600" in cookie


def test_repeat_login_does_not_create_duplicate_user(client, session_factory):
    first = _login(client).json()
    second = _login(client).json()
    assert first["id"] == second["id"]
    assert len(_users(session_factory)) == 1


def test_repeat_login_refreshes_profile_and_last_active(client, session_factory, verifier):
    _login(client)
    before = _users(session_factory)[0].last_active_at
    verifier.identities["alice-token"] = ALICE.__class__(
        sub=ALICE.sub, email="alice.new@example.com", name="Alice Renamed", picture=None
    )
    _login(client)
    users = _users(session_factory)
    assert len(users) == 1
    assert users[0].email == "alice.new@example.com"
    assert users[0].name == "Alice Renamed"
    assert users[0].last_active_at >= before


def test_identity_is_keyed_on_google_sub_not_email(client, session_factory, verifier):
    verifier.identities["other-token"] = ALICE.__class__(
        sub="a-different-sub", email=ALICE.email, name="Other", picture=None
    )
    first = _login(client).json()
    second = _login(client, "other-token").json()
    assert first["id"] != second["id"]
    assert len(_users(session_factory)) == 2


def test_frontend_supplied_role_is_rejected_and_never_grants_admin(client, session_factory):
    response = client.post("/auth/google", json={"credential": "alice-token", "role": "admin"})
    assert response.status_code == 422
    assert _users(session_factory) == []

    # A normal login afterwards is a learner regardless.
    assert _login(client).json()["role"] == "learner"


def test_forged_admin_claim_in_session_token_does_not_grant_admin(client, session_factory):
    user_id = _login(client).json()["id"]
    settings = get_settings()
    forged = jwt.encode(
        {
            "sub": user_id,
            "role": "admin",
            "iat": datetime.now(timezone.utc),
            "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
        },
        settings.jwt_secret.get_secret_value(),
        algorithm="HS256",
    )
    _set_session(client, forged)
    assert client.get("/auth/me").json()["role"] == "learner"  # role always comes from the database


# --- /auth/me and protection -------------------------------------------------

def test_authenticated_user_can_read_me(client):
    _login(client)
    response = client.get("/auth/me")
    assert response.status_code == 200
    body = response.json()
    assert body["email"] == "alice@example.com"
    assert body["role"] == "learner"
    assert set(body) == {"id", "name", "email", "picture_url", "role", "onboarding_completed", "created_at", "last_active_at"}


def test_me_without_session_is_401(client):
    assert client.get("/auth/me").status_code == 401


def test_me_with_garbage_token_is_401(client):
    _set_session(client, "garbage")
    assert client.get("/auth/me").status_code == 401


def test_me_with_token_signed_by_wrong_secret_is_401(client):
    user_id = _login(client).json()["id"]
    bad = jwt.encode(
        {"sub": user_id, "iat": datetime.now(timezone.utc), "exp": datetime.now(timezone.utc) + timedelta(minutes=5)},
        "x" * 40,
        algorithm="HS256",
    )
    _set_session(client, bad)
    assert client.get("/auth/me").status_code == 401


def test_me_with_alg_none_token_is_401(client):
    user_id = _login(client).json()["id"]
    unsigned = jwt.encode({"sub": user_id, "exp": datetime.now(timezone.utc) + timedelta(minutes=5)}, key=None, algorithm="none")
    _set_session(client, unsigned)
    assert client.get("/auth/me").status_code == 401


def test_me_with_expired_session_token_is_401(client):
    user_id = _login(client).json()["id"]
    settings = get_settings()
    expired = jwt.encode(
        {
            "sub": user_id,
            "iat": datetime.now(timezone.utc) - timedelta(hours=2),
            "exp": datetime.now(timezone.utc) - timedelta(hours=1),
        },
        settings.jwt_secret.get_secret_value(),
        algorithm="HS256",
    )
    _set_session(client, expired)
    assert client.get("/auth/me").status_code == 401


def test_me_for_deleted_user_is_401(client, session_factory):
    _login(client)
    with session_factory() as db:
        db.delete(db.scalar(select(User)))
        db.commit()
    assert client.get("/auth/me").status_code == 401


def test_disabled_user_cannot_use_session_or_log_in(client, session_factory):
    _login(client)
    with session_factory() as db:
        user = db.scalar(select(User))
        user.status = "disabled"
        db.commit()
    assert client.get("/auth/me").status_code == 403
    client.cookies.clear()
    assert _login(client).status_code == 403


def test_logout_clears_cookie_and_ends_access(client):
    _login(client)
    response = client.post("/auth/logout")
    assert response.status_code == 204
    assert "lingotrack_session=" in response.headers["set-cookie"].lower()
    assert client.get("/auth/me").status_code == 401


def test_secure_flag_is_set_when_configured(session_factory, verifier, monkeypatch):
    monkeypatch.setenv("COOKIE_SECURE", "true")
    get_settings.cache_clear()
    from fastapi.testclient import TestClient

    app = create_app()

    def _get_db():
        db = session_factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _get_db
    app.dependency_overrides[get_google_verifier] = lambda: verifier
    with TestClient(app, base_url="https://testserver") as secure_client:
        response = secure_client.post("/auth/google", json={"credential": "alice-token"})
    assert "secure" in response.headers["set-cookie"].lower()


def test_session_token_contains_only_user_id_and_timestamps():
    import uuid

    token = create_access_token(uuid.uuid4(), get_settings())
    claims = jwt.decode(token, options={"verify_signature": False})
    assert set(claims) == {"sub", "iat", "exp"}


# --- native Android Google auth + rotating refresh sessions ----------------

def test_native_google_login_returns_bearer_token_and_authenticates_protected_routes(client, session_factory):
    from app.models.refresh_session import RefreshSession

    res = client.post("/auth/google/native", json={"credential": "alice-token"})
    assert res.status_code == 200
    body = res.json()
    assert body["token_type"] == "bearer"
    assert body["expires_in"] == 15 * 60
    assert body["refresh_expires_in"] == 30 * 86400
    assert len(body["refresh_token"]) >= 32
    assert body["user"]["email"] == "alice@example.com"
    assert body["user"]["role"] == "learner"
    assert "google_sub" not in body["user"]
    assert "set-cookie" not in res.headers

    # Only HMAC-SHA256 hash (64 hex chars) is stored in PostgreSQL; never plaintext.
    with session_factory() as db:
        rows = list(db.scalars(select(RefreshSession)))
        assert len(rows) == 1
        assert len(rows[0].token_hash) == 64
        assert rows[0].token_hash != body["refresh_token"]

    token = body["access_token"]
    client.cookies.clear()
    me = client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["email"] == "alice@example.com"
    # Role enforcement still applies on admin routes for native learner Bearer tokens.
    assert client.get("/admin/overview", headers={"Authorization": f"Bearer {token}"}).status_code == 403


def test_native_refresh_rotates_tokens_and_detects_reuse_across_family(client, session_factory):
    from app.models.refresh_session import RefreshSession

    res = client.post("/auth/google/native", json={"credential": "alice-token"})
    first = res.json()
    client.cookies.clear()

    # Rotate 1 -> 2
    r2 = client.post("/auth/native/refresh", json={"refresh_token": first["refresh_token"]})
    assert r2.status_code == 200
    second = r2.json()
    assert second["refresh_token"] != first["refresh_token"]
    assert second["access_token"] != first["access_token"]
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {second['access_token']}"}).status_code == 200

    # Replaying the already-used refresh token #1 revokes the entire token family immediately!
    reuse = client.post("/auth/native/refresh", json={"refresh_token": first["refresh_token"]})
    assert reuse.status_code == 401
    assert client.post("/auth/native/refresh", json={"refresh_token": second["refresh_token"]}).status_code == 401
    # Previously issued active access JWTs in the revoked family must immediately stop working too.
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {second['access_token']}"}).status_code == 401
    with session_factory() as db:
        rows = list(db.scalars(select(RefreshSession)))
        assert len(rows) == 2
        assert all(r.revoked_at is not None and r.revoke_reason == "reuse_detected" for r in rows)


def test_native_logout_revokes_session_family_and_blocks_existing_access_token(client):
    res = client.post("/auth/google/native", json={"credential": "alice-token"})
    body = res.json()
    client.cookies.clear()

    out = client.post(
        "/auth/logout",
        json={"refresh_token": body["refresh_token"]},
        headers={"Authorization": f"Bearer {body['access_token']}"},
    )
    assert out.status_code == 204
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"}).status_code == 401
    assert client.post("/auth/native/refresh", json={"refresh_token": body["refresh_token"]}).status_code == 401


def test_native_refresh_respects_absolute_lifetime_cap(client, session_factory):
    from app.models.refresh_session import RefreshSession

    res = client.post("/auth/google/native", json={"credential": "alice-token"})
    rt = res.json()["refresh_token"]
    client.cookies.clear()
    with session_factory() as db:
        row = db.scalar(select(RefreshSession))
        row.absolute_expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.commit()
    assert client.post("/auth/native/refresh", json={"refresh_token": rt}).status_code == 401


def test_native_bearer_rejects_disabled_tampered_or_missing_sid_tokens(client, session_factory):
    res = client.post("/auth/google/native", json={"credential": "alice-token"})
    body = res.json()
    token = body["access_token"]
    client.cookies.clear()

    assert client.get("/auth/me", headers={"Authorization": f"Bearer {token}tampered"}).status_code == 401
    assert client.get("/auth/me", headers={"Authorization": "Basic dXNlcjpwYXNz"}).status_code == 401

    # Web/cookie-style JWT lacking `sid` cannot be used as a native Bearer token.
    stateless = create_access_token(uuid.UUID(body["user"]["id"]), get_settings())
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {stateless}"}).status_code == 401

    with session_factory() as db:
        user = db.scalar(select(User))
        user.status = "disabled"
        db.commit()
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 403
    assert client.post("/auth/native/refresh", json={"refresh_token": body["refresh_token"]}).status_code == 403
    assert client.post("/auth/google/native", json={"credential": "alice-token"}).status_code == 403
