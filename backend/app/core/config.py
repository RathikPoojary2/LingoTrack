import re
from functools import lru_cache
from typing import Literal
from urllib.parse import urlsplit

from pydantic import SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def normalize_database_url(url: str) -> str:
    """Make a plain Neon/Postgres URL use the psycopg (v3) SQLAlchemy driver."""
    url = url.strip()
    for prefix in ("postgresql://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    if url.startswith("postgresql+psycopg://"):
        return url
    raise ValueError("must be a PostgreSQL URL (postgresql://...)")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "LingoTrack API"
    app_env: str = "development"

    # Required. Pooled Neon URL for the running app.
    database_url: str
    # Optional. Direct (non-pooled) Neon URL, preferred by Alembic.
    database_url_direct: str | None = None

    # Google OAuth *client ID* (public). The client secret is not needed to verify ID tokens.
    google_client_id: str

    # Google Cloud Translation API key for interface-text translation (server-side only, optional). Without it the
    # translations endpoint serves the cache and English fallback. Never expose it to the browser.
    google_translate_api_key: SecretStr | None = None

    # Gemini Live API key for speaking practice (server-side only, optional). It is NEVER sent to the browser: the
    # backend exchanges it for a one-use, short-lived ephemeral token. Without it speaking practice is unavailable and
    # every other feature keeps working.
    gemini_live_api_key: SecretStr | None = None
    gemini_live_model: str = "gemini-3.8-live"

    # Gemini text/embedding API key for the offline Language History agents (server-side only, optional). It is used by
    # operator commands that prepare episodes ahead of time, never per learner request. Without it nothing else changes.
    gemini_api_key: SecretStr | None = None
    gemini_text_model: str = "gemini-3.6-flash"
    # Tried once when the main text model is overloaded or unavailable (for example HTTP 503 "high demand"). Empty = no fallback.
    gemini_text_fallback_model: str = "gemini-3.1-flash-lite"
    gemini_embedding_model: str = "gemini-embedding-001"

    # ---- Email automation (transactional + learning emails). Everything is optional: with EMAIL_PROVIDER=disabled (the
    # default) events are recorded as "skipped" and nothing is sent, and no other feature is affected.
    # Public URL of the React app. Every link in an email is built from it (validated: http(s), no path, no trailing slash).
    app_base_url: str = "http://localhost:5173"
    email_provider: Literal["disabled", "resend", "smtp", "gmail_api"] = "disabled"
    # SMTP (for example Gmail): STARTTLS on port 587 with a verified certificate. For Gmail use an APP PASSWORD (Google account,
    # 2-Step Verification on), never the account password. Server-side only; never logged, never shown in the admin portal.
    smtp_host: str = "smtp.gmail.com"
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: SecretStr | None = None
    smtp_timeout_seconds: int = 20
    # Gmail API (HTTPS with OAuth2 refresh token and gmail.send scope). Server-side only; never logged or returned to clients.
    gmail_client_id: str | None = None
    gmail_client_secret: SecretStr | None = None
    gmail_refresh_token: SecretStr | None = None
    gmail_sender_email: str | None = None
    gmail_daily_limit: int = 400
    gmail_timeout_seconds: int = 15
    resend_api_key: SecretStr | None = None
    # Resend webhook signing secret ("whsec_..."); without it the webhook endpoint rejects every request.
    resend_webhook_secret: SecretStr | None = None
    email_from: str = "LingoTrack <hello@example.com>"  # must be an address on a domain verified with the provider
    email_reply_to: str | None = None
    email_inactivity_days: int = 3           # remind a learner who has not practised for this many days
    email_inactivity_min_gap_days: int = 14  # never send two inactivity reminders closer than this
    email_inactivity_max_age_days: int = 60  # stop reminding people who have been away this long
    email_max_nonessential_per_day: int = 2   # achievement/streak/reminder emails one user can receive per 24 hours
    email_streak_milestones: str = "3,7,14,30,60,100"
    email_max_attempts: int = 4              # delivery attempts (first send + retries) before a send is marked failed
    email_disabled_templates: str = ""       # comma-separated template names to switch off, e.g. inactivity_reminder
    email_dispatch: Literal["thread", "none"] = "thread"  # "thread": send right after the request; "none": only the worker sends
    email_scheduler: bool = False            # run the email agent inside the API process (sends due emails, queues daily inactivity reminders)
    email_scheduler_interval_seconds: int = 120   # how often it sends what is queued or due for retry
    email_scheduler_inactivity_hour_utc: int = 9  # inactivity reminders are queued once a day, from this UTC hour

    # Browser origins allowed to call this API with the session cookie (comma separated, e.g. the React app's URL).
    # Empty (default) means no CORS headers at all, which suits a same-origin deployment. Never "*" (credentials).
    cors_allowed_origins: str = ""

    # Signs our own session tokens. Generate with: python -c "import secrets; print(secrets.token_urlsafe(48))"
    jwt_secret: SecretStr
    access_token_expire_minutes: int = 60
    native_access_token_expire_minutes: int = 15
    native_refresh_token_expire_days: int = 30
    native_refresh_max_lifetime_days: int = 90

    # Session cookie attributes. Secure should be true everywhere except plain-http local development.
    session_cookie_name: str = "lingotrack_session"
    cookie_secure: bool = True
    cookie_samesite: Literal["lax", "strict", "none"] = "lax"

    @field_validator("database_url", "database_url_direct")
    @classmethod
    def _validate_database_url(cls, value: str | None) -> str | None:
        if value is None or value == "":
            return None
        return normalize_database_url(value)

    @field_validator("database_url")
    @classmethod
    def _database_url_required(cls, value: str | None) -> str:
        if not value:
            raise ValueError("DATABASE_URL must not be empty")
        return value

    @field_validator("google_client_id")
    @classmethod
    def _client_id_required(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("GOOGLE_CLIENT_ID must not be empty")
        return value

    @field_validator("jwt_secret")
    @classmethod
    def _jwt_secret_strong_enough(cls, value: SecretStr) -> SecretStr:
        if len(value.get_secret_value()) < 32:
            raise ValueError("JWT_SECRET must be at least 32 characters")
        return value

    @field_validator("gemini_live_model", "gemini_text_model", "gemini_embedding_model", "gemini_text_fallback_model")
    @classmethod
    def _model_id_safe(cls, value: str, info) -> str:
        if info.field_name == "gemini_text_fallback_model" and not value:
            return value  # empty switches the fallback off
        # The id is placed into a request body and a token constraint: allow only a plain model id.
        if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{0,99}", value):
            raise ValueError("Gemini model settings must be a plain model id such as gemini-3.6-flash")
        return value

    @field_validator("app_base_url")
    @classmethod
    def _app_base_url_valid(cls, value: str) -> str:
        parts = urlsplit(value.strip())
        if parts.scheme not in ("http", "https") or not parts.netloc or parts.path not in ("", "/") or parts.query or parts.fragment:
            raise ValueError("APP_BASE_URL must be an origin such as https://app.example.com (no path, query or fragment)")
        return f"{parts.scheme}://{parts.netloc}"

    @field_validator("email_from", "email_reply_to", "gmail_sender_email")
    @classmethod
    def _email_header_safe(cls, value: str | None) -> str | None:
        if value is None or value.strip() == "":
            return None
        value = value.strip()
        if re.search(r"[\r\n\x00]", value) or not re.fullmatch(r"(?:[^<>@]+ <)?[^<>@\s]+@[^<>@\s]+\.[^<>@\s]+>?", value):
            raise ValueError("must be an address like hello@example.com or LingoTrack <hello@example.com>")
        return value

    @field_validator("smtp_host")
    @classmethod
    def _smtp_host_valid(cls, value: str) -> str:
        value = value.strip().lower()
        if not re.fullmatch(r"[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?", value):
            raise ValueError("SMTP_HOST must be a plain host name such as smtp.gmail.com")
        return value

    @field_validator("smtp_port")
    @classmethod
    def _smtp_port_valid(cls, value: int) -> int:
        if value == 465:
            raise ValueError("port 465 means implicit TLS, which is not supported: use 587 (STARTTLS)")
        if not 1 <= value <= 65535:
            raise ValueError("SMTP_PORT must be between 1 and 65535")
        return value

    @field_validator("smtp_username")
    @classmethod
    def _smtp_username_safe(cls, value: str | None) -> str | None:
        if value is None or value.strip() == "":
            return None
        value = value.strip()
        if re.search(r"[\r\n\x00\s]", value) or len(value) > 254:
            raise ValueError("SMTP_USERNAME must be a single line without spaces")
        return value

    @field_validator("smtp_timeout_seconds", "gmail_timeout_seconds")
    @classmethod
    def _smtp_timeout_valid(cls, value: int, info) -> int:
        if not 3 <= value <= 120:
            raise ValueError(f"{info.field_name.upper()} must be between 3 and 120")
        return value

    @field_validator("gmail_client_id")
    @classmethod
    def _gmail_client_id_safe(cls, value: str | None) -> str | None:
        if value is None or value.strip() == "":
            return None
        value = value.strip()
        if re.search(r"[\r\n\x00\s]", value) or len(value) > 256:
            raise ValueError("GMAIL_CLIENT_ID must be a single line without spaces")
        return value

    @field_validator("gmail_daily_limit")
    @classmethod
    def _gmail_daily_limit_valid(cls, value: int) -> int:
        if value < 1 or value > 10000:
            raise ValueError("GMAIL_DAILY_LIMIT must be between 1 and 10000")
        return value

    @field_validator("email_inactivity_days", "email_inactivity_min_gap_days", "email_inactivity_max_age_days", "email_max_attempts", "email_max_nonessential_per_day")
    @classmethod
    def _email_counts_in_range(cls, value: int) -> int:
        if value < 1 or value > 365:
            raise ValueError("must be between 1 and 365")
        return value

    @field_validator("email_scheduler_interval_seconds")
    @classmethod
    def _scheduler_interval_in_range(cls, value: int) -> int:
        if value < 30 or value > 3600:
            raise ValueError("EMAIL_SCHEDULER_INTERVAL_SECONDS must be between 30 and 3600")
        return value

    @field_validator("email_scheduler_inactivity_hour_utc")
    @classmethod
    def _scheduler_hour_in_range(cls, value: int) -> int:
        if value < 0 or value > 23:
            raise ValueError("EMAIL_SCHEDULER_INACTIVITY_HOUR_UTC must be between 0 and 23")
        return value

    @field_validator("email_streak_milestones")
    @classmethod
    def _streak_milestones_valid(cls, value: str) -> str:
        try:
            days = [int(p) for p in value.split(",") if p.strip()]
        except ValueError:
            raise ValueError("EMAIL_STREAK_MILESTONES must be comma-separated whole numbers") from None
        if not days or any(d < 2 or d > 3650 for d in days):
            raise ValueError("EMAIL_STREAK_MILESTONES needs at least one value between 2 and 3650")
        return ",".join(str(d) for d in sorted(set(days)))

    @property
    def streak_milestones(self) -> list[int]:
        return [int(p) for p in self.email_streak_milestones.split(",")]

    @property
    def disabled_templates(self) -> set[str]:
        return {p.strip() for p in self.email_disabled_templates.split(",") if p.strip()}

    @field_validator("cors_allowed_origins")
    @classmethod
    def _cors_origins_valid(cls, value: str) -> str:
        for origin in [o.strip() for o in value.split(",") if o.strip()]:
            if origin == "*" or not origin.startswith(("http://", "https://")) or origin.endswith("/"):
                raise ValueError("CORS_ALLOWED_ORIGINS must be comma-separated origins like https://app.example.com (no '*', no trailing slash)")
        return value

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.cors_allowed_origins.split(",") if o.strip()]

    @field_validator("access_token_expire_minutes", "native_access_token_expire_minutes")
    @classmethod
    def _expiry_positive(cls, value: int) -> int:
        if value < 1:
            raise ValueError("Token expiry minutes must be at least 1")
        return value

    @field_validator("native_refresh_token_expire_days", "native_refresh_max_lifetime_days")
    @classmethod
    def _refresh_days_in_range(cls, value: int) -> int:
        if value < 1 or value > 365:
            raise ValueError("Native refresh lifetime days must be between 1 and 365")
        return value

    @model_validator(mode="after")
    def _refresh_cap_valid(self) -> "Settings":
        if self.native_refresh_max_lifetime_days < self.native_refresh_token_expire_days:
            raise ValueError("NATIVE_REFRESH_MAX_LIFETIME_DAYS must be >= NATIVE_REFRESH_TOKEN_EXPIRE_DAYS")
        return self

    @model_validator(mode="after")
    def _samesite_none_requires_secure(self) -> "Settings":
        if self.cookie_samesite == "none" and not self.cookie_secure:
            raise ValueError("COOKIE_SAMESITE=none requires COOKIE_SECURE=true")
        return self

    @property
    def effective_email_sender(self) -> str:
        if self.email_provider == "gmail_api" and self.gmail_sender_email:
            return self.gmail_sender_email
        return self.email_from

    @property
    def migration_database_url(self) -> str:
        return self.database_url_direct or self.database_url


@lru_cache
def get_settings() -> Settings:
    # Only reads environment / .env; makes no network calls.
    return Settings()
