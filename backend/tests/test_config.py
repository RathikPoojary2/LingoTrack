import pytest
from pydantic import ValidationError

from app.core.config import Settings, normalize_database_url


def test_plain_postgres_url_is_normalized_to_psycopg():
    url = "postgresql://u:p@ep-x-pooler.neon.tech/db?sslmode=require"
    assert normalize_database_url(url) == "postgresql+psycopg://u:p@ep-x-pooler.neon.tech/db?sslmode=require"


def test_postgres_scheme_alias_is_normalized():
    assert normalize_database_url("postgres://u:p@h/db").startswith("postgresql+psycopg://")


def test_non_postgres_url_is_rejected():
    with pytest.raises(ValueError):
        normalize_database_url("mysql://u:p@h/db")


def test_settings_require_database_url(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_settings_reject_empty_database_url(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_settings_require_google_client_id(monkeypatch):
    monkeypatch.delenv("GOOGLE_CLIENT_ID", raising=False)
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_settings_reject_short_jwt_secret(monkeypatch):
    monkeypatch.setenv("JWT_SECRET", "too-short")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_settings_require_jwt_secret(monkeypatch):
    monkeypatch.delenv("JWT_SECRET", raising=False)
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_samesite_none_requires_secure_cookie(monkeypatch):
    monkeypatch.setenv("COOKIE_SAMESITE", "none")
    monkeypatch.setenv("COOKIE_SECURE", "false")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_jwt_secret_is_not_exposed_in_repr():
    assert "test-secret" not in repr(Settings(_env_file=None))


def test_migration_url_prefers_direct_url(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@pooler/db")
    monkeypatch.setenv("DATABASE_URL_DIRECT", "postgresql://u:p@direct/db")
    settings = Settings(_env_file=None)
    assert "direct" in settings.migration_database_url
    assert "pooler" in settings.database_url


def test_migration_url_falls_back_to_database_url(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@pooler/db")
    monkeypatch.delenv("DATABASE_URL_DIRECT", raising=False)
    settings = Settings(_env_file=None)
    assert settings.migration_database_url == settings.database_url
