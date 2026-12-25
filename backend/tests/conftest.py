import os

import pytest

# Dummy values so settings validate; nothing here ever connects to a real database or to Google.
os.environ["DATABASE_URL"] = "postgresql://test:test@localhost:5432/test"
os.environ.pop("DATABASE_URL_DIRECT", None)
os.environ["GOOGLE_CLIENT_ID"] = "test-client-id.apps.googleusercontent.com"
os.environ["JWT_SECRET"] = "test-secret-test-secret-test-secret-0123456789"
os.environ["ACCESS_TOKEN_EXPIRE_MINUTES"] = "60"
os.environ["NATIVE_ACCESS_TOKEN_EXPIRE_MINUTES"] = "15"
os.environ["NATIVE_REFRESH_TOKEN_EXPIRE_DAYS"] = "30"
os.environ["NATIVE_REFRESH_MAX_LIFETIME_DAYS"] = "90"
os.environ["COOKIE_SECURE"] = "false"  # TestClient talks plain http
os.environ["COOKIE_SAMESITE"] = "lax"
# Never let a developer's real .env leak into tests: no real translation key (so no test can spend quota) and no CORS.
os.environ["GOOGLE_TRANSLATE_API_KEY"] = ""
os.environ["CORS_ALLOWED_ORIGINS"] = ""
os.environ["GEMINI_LIVE_API_KEY"] = ""
os.environ["EMAIL_PROVIDER"] = "disabled"  # no test may reach a real email provider
os.environ["EMAIL_DISPATCH"] = "none"
os.environ["RESEND_API_KEY"] = ""
os.environ["RESEND_WEBHOOK_SECRET"] = ""
os.environ["SMTP_USERNAME"] = ""  # nor a real SMTP server
os.environ["SMTP_PASSWORD"] = ""
os.environ["SMTP_HOST"] = "smtp.gmail.com"
os.environ["SMTP_PORT"] = "587"
os.environ["GEMINI_API_KEY"] = ""  # no test may call the text/embedding API
os.environ["GEMINI_LIVE_MODEL"] = "gemini-3.8-live"

from app.core.config import get_settings  # noqa: E402
from app.db import session as db_session  # noqa: E402


@pytest.fixture(autouse=True)
def _reset_caches():
    get_settings.cache_clear()
    db_session.get_sessionmaker.cache_clear()
    db_session.get_engine.cache_clear()
    yield
    get_settings.cache_clear()
    db_session.get_sessionmaker.cache_clear()
    db_session.get_engine.cache_clear()
