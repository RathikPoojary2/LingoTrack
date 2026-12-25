"""Production-readiness checks: route protection, readiness probe, CORS, configuration, error responses, OpenAPI.

MOCKED: SQLite and a fake Google verifier; nothing here contacts Neon or Google.
"""
import re
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from app.core.config import Settings, get_settings
from app.main import create_app, expected_heads
from tests.admin_fixtures import as_admin
from tests.content_fixtures import client, login, onboard, seeded, session_factory, verifier  # noqa: F401

BACKEND = Path(__file__).resolve().parent.parent
METHODS = ("get", "post", "put", "patch", "delete")
PUBLIC = {
    ("GET", "/health"), ("GET", "/ready"), ("GET", "/languages"), ("POST", "/auth/google"), ("POST", "/auth/google/native"),
    ("POST", "/auth/native/refresh"), ("POST", "/auth/logout"),
    # Email: no session exists for these callers. Each is authorised by its own mechanism and tested in test_email.py:
    # unsubscribe links carry an HMAC-signed token; the Resend webhook must carry a valid Svix signature (else 401).
    ("POST", "/email/unsubscribe"), ("POST", "/email/unsubscribe-one-click"), ("POST", "/email/webhooks/resend"),
}


def operations(client):
    paths = client.app.openapi()["paths"]
    return [(m.upper(), p, op) for p, ops in paths.items() for m, op in ops.items() if m in METHODS]


def fill(path):
    for name in ("user_id", "course_id", "section_id", "unit_id", "vocabulary_id", "sentence_id", "question_id", "entry_id"):
        path = path.replace("{" + name + "}", str(uuid.uuid4()))
    return path.replace("{code}", "de").replace("{category}", "mixed").replace("{attempt_id}", str(uuid.uuid4()))


# --- route protection ----------------------------------------------------------------------------------------------------------

def test_every_route_except_the_documented_public_ones_requires_authentication(client):
    checked = 0
    for method, path, _ in operations(client):
        if (method, path) in PUBLIC:
            continue
        kwargs = {"json": {}} if method in ("POST", "PUT", "PATCH") else {}
        response = client.request(method, fill(path), **kwargs)
        assert response.status_code == 401, (method, path, response.status_code)
        checked += 1
    assert checked >= 45


def test_the_public_routes_are_exactly_the_documented_ones(client):
    assert PUBLIC <= {(m, p) for m, p, _ in operations(client)}
    assert client.get("/health").status_code == 200 and client.get("/languages").status_code == 200
    assert client.post("/auth/logout").status_code == 204
    assert client.post("/auth/google", json={"credential": "nope"}).status_code == 401
    assert client.post("/auth/google/native", json={"credential": "nope"}).status_code == 401
    assert client.post("/auth/native/refresh", json={"refresh_token": "x" * 24}).status_code == 401


def test_learner_routes_require_onboarding_but_account_routes_do_not(client, seeded):
    login(client)  # signed in, not onboarded
    assert client.get("/auth/me").status_code == 200
    assert client.get("/onboarding").status_code == 200
    assert client.post("/translations", json={"language": "hi"}).status_code == 200
    for path in ("/dashboard", "/progress", "/practice", "/revision", "/achievements", "/settings", "/vocabulary", "/courses"):
        response = client.get(path)
        assert response.status_code == 403 and response.json()["detail"] == "Onboarding required", path


# --- readiness ------------------------------------------------------------------------------------------------------------------------

def test_readiness_requires_a_database_at_the_expected_schema_revision(client, session_factory):
    unavailable = client.get("/ready")  # test database has no alembic_version table at all
    assert unavailable.status_code == 503 and unavailable.json() == {"status": "unavailable"}
    with session_factory() as db:
        db.execute(text("create table alembic_version (version_num varchar(32) not null)"))
        db.execute(text("insert into alembic_version values ('0001')"))
        db.commit()
    stale = client.get("/ready")
    assert stale.status_code == 503 and stale.json() == {"status": "schema_mismatch"}
    with session_factory() as db:
        db.execute(text("update alembic_version set version_num = :v"), {"v": expected_heads()[0]})
        db.commit()
    ok = client.get("/ready")
    assert ok.status_code == 200 and ok.json() == {"status": "ready"}


def test_readiness_never_reveals_connection_details(client):
    body = client.get("/ready").text
    for secret in ("postgresql", "password", "test:test", "localhost", "Traceback", "sqlite", "alembic_version"):
        assert secret not in body


def test_health_is_independent_of_the_database(client):
    assert client.get("/health").json() == {"status": "ok", "service": "LingoTrack API"}


def test_expected_head_matches_the_single_migration_head():
    assert expected_heads() == ["0014"]


# --- CORS -----------------------------------------------------------------------------------------------------------------------------

def build(monkeypatch, origins):
    monkeypatch.setenv("CORS_ALLOWED_ORIGINS", origins)
    get_settings.cache_clear()
    return TestClient(create_app())


def test_no_cors_headers_by_default(monkeypatch):
    c = build(monkeypatch, "")
    response = c.get("/health", headers={"Origin": "https://evil.example.com"})
    assert "access-control-allow-origin" not in response.headers
    preflight = c.options("/auth/me", headers={"Origin": "https://evil.example.com", "Access-Control-Request-Method": "GET"})
    assert "access-control-allow-origin" not in preflight.headers


def test_a_configured_origin_gets_credentialed_cors_and_others_do_not(monkeypatch):
    c = build(monkeypatch, "https://app.example.com, http://localhost:5173")
    ok = c.get("/health", headers={"Origin": "https://app.example.com"})
    assert ok.headers["access-control-allow-origin"] == "https://app.example.com" and ok.headers["access-control-allow-credentials"] == "true"
    assert c.get("/health", headers={"Origin": "http://localhost:5173"}).headers["access-control-allow-origin"] == "http://localhost:5173"
    assert "access-control-allow-origin" not in c.get("/health", headers={"Origin": "https://evil.example.com"}).headers
    pre = c.options("/settings/preferences", headers={"Origin": "https://app.example.com", "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "content-type"})
    assert pre.status_code == 200 and "PUT" in pre.headers["access-control-allow-methods"] and pre.headers["access-control-allow-credentials"] == "true"
    auth_pre = c.options("/auth/me", headers={"Origin": "https://localhost", "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "content-type, authorization"})
    assert "access-control-allow-origin" not in auth_pre.headers  # https://localhost not in CORS_ALLOWED_ORIGINS above
    c_native = build(monkeypatch, "https://app.example.com, https://localhost")
    native_pre = c_native.options("/auth/me", headers={"Origin": "https://localhost", "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "content-type, authorization"})
    assert native_pre.status_code == 200 and native_pre.headers["access-control-allow-origin"] == "https://localhost" and "authorization" in native_pre.headers["access-control-allow-headers"].lower()
    disallowed_hdr = c_native.options("/auth/me", headers={"Origin": "https://localhost", "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "x-custom-header"})
    assert disallowed_hdr.status_code == 400
    denied = c.options("/settings/preferences", headers={"Origin": "https://evil.example.com", "Access-Control-Request-Method": "PUT"})
    assert "access-control-allow-origin" not in denied.headers


@pytest.mark.parametrize("value", ["*", "https://app.example.com/", "ftp://x.example.com", "app.example.com", "https://ok.example.com,*"])
def test_unsafe_cors_origins_are_rejected_at_startup(value):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, cors_allowed_origins=value)


def test_cors_origins_are_parsed():
    assert Settings(_env_file=None, cors_allowed_origins=" https://a.com , http://localhost:5173 ,").cors_origins == ["https://a.com", "http://localhost:5173"]
    assert Settings(_env_file=None).cors_origins == []


# --- configuration ----------------------------------------------------------------------------------------------------------------------

def test_every_setting_is_documented_in_env_example():
    documented = set(re.findall(r"^#?\s*([A-Z][A-Z0-9_]+)=", (BACKEND / ".env.example").read_text(encoding="utf-8"), re.M))
    missing = {name.upper() for name in Settings.model_fields} - documented
    assert not missing, f"undocumented settings: {missing}"


def test_env_example_contains_no_real_secret_values():
    text_ = (BACKEND / ".env.example").read_text(encoding="utf-8")
    assert "AIza" not in text_ and not re.search(r"postgresql://[^:\s]+:(?!PASSWORD)[^@\s]+@", text_)


def test_the_real_env_file_is_ignored_by_git():
    ignore = (BACKEND.parent / ".gitignore").read_text(encoding="utf-8")
    assert re.search(r"^\.env$|^\*\*/\.env$|^backend/\.env$|^\.env\b", ignore, re.M), "backend/.env must be git-ignored"


def test_cookie_defaults_are_secure_and_httponly(client):
    assert Settings.model_fields["cookie_secure"].default is True  # secure unless explicitly relaxed for plain-http development
    login(client)
    set_cookie = client.post("/auth/google", json={"credential": "alice-token"}).headers["set-cookie"].lower()
    assert "httponly" in set_cookie and "samesite=lax" in set_cookie and "path=/" in set_cookie


# --- error responses ----------------------------------------------------------------------------------------------------------------------

def quiet_client(client):
    other = TestClient(client.app, raise_server_exceptions=False)
    other.cookies.update(client.cookies)
    return other


def test_unexpected_errors_return_a_generic_500_without_internals(client, seeded, monkeypatch):
    import app.services.dashboard as dashboard_service

    onboard(client, unlock_all=False)

    def boom(*args, **kwargs):
        raise RuntimeError("password=hunter2 postgresql://user:pw@host/db")

    monkeypatch.setattr(dashboard_service, "get_dashboard", boom)
    response = quiet_client(client).get("/dashboard")
    assert response.status_code == 500 and response.json() == {"detail": "Internal server error"}
    for secret in ("hunter2", "postgresql", "Traceback", "RuntimeError"):
        assert secret not in response.text


def test_database_failures_return_a_generic_503(client, seeded, monkeypatch):
    import app.services.dashboard as dashboard_service

    onboard(client, unlock_all=False)

    def down(*args, **kwargs):
        raise OperationalError("SELECT 1", {}, Exception("connection to host=ep-secret.neon.tech failed password=hunter2"))

    monkeypatch.setattr(dashboard_service, "get_dashboard", down)
    response = quiet_client(client).get("/dashboard")
    assert response.status_code == 503 and response.json() == {"detail": "Database temporarily unavailable"}
    assert "hunter2" not in response.text and "neon.tech" not in response.text


def test_validation_errors_do_not_echo_server_internals(client, seeded):
    as_admin(client, seeded)
    response = client.get("/admin/users", params={"limit": "abc"})
    assert response.status_code == 422 and "Traceback" not in response.text and "app/" not in response.text


# --- OpenAPI ---------------------------------------------------------------------------------------------------------------------------------

def test_openapi_documents_every_operation_consistently(client):
    ops = operations(client)
    ids = [op["operationId"] for _, _, op in ops]
    assert len(ids) == len(set(ids))
    for method, path, op in ops:
        assert op.get("summary") and op.get("tags"), (method, path)
        success = [code for code in op["responses"] if code.startswith("2")]
        assert success, (method, path)
        if success[0] != "204":
            assert "content" in op["responses"][success[0]], (method, path)
        if path.startswith("/admin"):
            assert "admin" in op["tags"], path
    assert any(p.startswith("/admin") for _, p, _ in ops) and {"/practice", "/translations", "/achievements", "/settings", "/revision", "/dashboard"} <= {p for _, p, _ in ops}


def test_request_bodies_reject_unknown_fields_on_every_write_route(client):
    schemas = client.app.openapi()["components"]["schemas"]
    lenient = [name for name, schema in schemas.items() if name.endswith(("Request", "Create", "Update", "Replace", "In")) and schema.get("additionalProperties") is not False]
    assert not lenient, lenient
