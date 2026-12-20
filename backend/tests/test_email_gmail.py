"""Gmail API email provider: configuration, OAuth2 token refresh, MIME encoding, retries, daily limit & concurrency.

MOCKED: HTTP requests (`requests.post`) are replaced by a fake transport so no real OAuth exchange or Gmail send ever runs.
"""
import base64
import email as std_email
import logging
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone

import pytest
import requests
from sqlalchemy import create_engine, delete
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings, get_settings
from app.db.base import Base
from app.models.email import EmailDelivery
from app.models.user import User
from app.services import email_gmail, email_provider, email_service
from app.services.email_events import AchievementEarned, LearnerInactive, StreakMilestone, UserRegistered
from app.services.email_provider import (
    DailyQuotaExceededError, OutgoingEmail, PermanentEmailError, TemporaryEmailError,
)
from tests.admin_fixtures import as_admin, user_id
from tests.auth_fixtures import client, session_factory, verifier  # noqa: F401
from tests.content_fixtures import login, onboard
from tests.test_email import opt_in

CLIENT_ID = "123456-desktop.apps.googleusercontent.com"
CLIENT_SECRET = "GOCSPX-secret-client-value"
REFRESH_TOKEN = "1//0g-secret-refresh-token"
SENDER = "LingoTrack <sender.lingotrack@gmail.com>"
ACCESS_TOKEN = "ya29.fake-access-token-secret"


class FakeResponse:
    def __init__(self, status_code: int, payload: dict | None = None, headers: dict[str, str] | None = None):
        self.status_code = status_code
        self._payload = payload
        self.headers = headers or {}

    def json(self):
        if self._payload is None:
            raise ValueError("no json")
        return self._payload


class FakeHttpTransport:
    """Deterministic mock for requests.post covering oauth2.googleapis.com/token and gmail.googleapis.com/.../send."""

    def __init__(self):
        self.token_calls: list[dict] = []
        self.send_calls: list[dict] = []
        self.token_responses: list[FakeResponse | Exception] = []
        self.send_responses: list[FakeResponse | Exception] = []
        self.token_counter = 0
        self.send_counter = 0

    def __call__(self, url: str, *, data=None, json=None, headers=None, timeout=None):
        if url == email_gmail.GMAIL_TOKEN_URL:
            self.token_calls.append({"url": url, "data": data, "timeout": timeout})
            if self.token_responses:
                nxt = self.token_responses.pop(0)
                if isinstance(nxt, Exception):
                    raise nxt
                return nxt
            self.token_counter += 1
            return FakeResponse(
                200,
                {
                    "access_token": f"{ACCESS_TOKEN}-{self.token_counter}",
                    "expires_in": 3600,
                    "scope": email_gmail.GMAIL_SEND_SCOPE,
                    "token_type": "Bearer",
                },
            )
        if url == email_gmail.GMAIL_SEND_URL:
            self.send_calls.append({"url": url, "json": json, "headers": headers, "timeout": timeout})
            if self.send_responses:
                nxt = self.send_responses.pop(0)
                if isinstance(nxt, Exception):
                    raise nxt
                return nxt
            self.send_counter += 1
            return FakeResponse(200, {"id": f"gmail-msg-{self.send_counter}", "threadId": f"thr-{self.send_counter}"})
        raise AssertionError(f"unexpected URL {url}")


@pytest.fixture(autouse=True)
def fake_gmail_http(monkeypatch):
    transport = FakeHttpTransport()
    monkeypatch.setattr(email_gmail.requests, "post", transport)
    return transport


def provider(**over) -> email_gmail.GmailApiProvider:
    args = dict(
        client_id=CLIENT_ID,
        client_secret=CLIENT_SECRET,
        refresh_token=REFRESH_TOKEN,
        sender=SENDER,
        reply_to="support@lingotrack.test",
    )
    args.update(over)
    return email_gmail.GmailApiProvider(**args)


def mail(**over) -> OutgoingEmail:
    base = dict(
        to="learner@example.com",
        subject="Welcome to LingoTrack, Alice!",
        html="<p>Hello <b>Alice</b></p>",
        text="Hello Alice",
        idempotency_key="lingotrack-gmail-1",
        headers={
            "List-Unsubscribe": "<https://app.test/api/email/unsubscribe-one-click?t=x>",
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
        inline_images={"lumo": b"\x89PNG\r\n\x1a\nfakepng"},
    )
    base.update(over)
    return OutgoingEmail(**base)


def settings_for(**env) -> Settings:
    return Settings(_env_file=None, **{"database_url": "postgresql://u:p@localhost/db", "google_client_id": "x", "jwt_secret": "s" * 40, **env})


@pytest.fixture
def gmail_on(monkeypatch):
    """Configure EMAIL_PROVIDER=gmail_api against FakeHttpTransport. Request BEFORE `client`."""
    for key, value in {
        "EMAIL_PROVIDER": "gmail_api",
        "GMAIL_CLIENT_ID": CLIENT_ID,
        "GMAIL_CLIENT_SECRET": CLIENT_SECRET,
        "GMAIL_REFRESH_TOKEN": REFRESH_TOKEN,
        "GMAIL_SENDER_EMAIL": SENDER,
        "GMAIL_DAILY_LIMIT": "400",
        "APP_BASE_URL": "https://app.test",
        "EMAIL_DISPATCH": "none",
    }.items():
        monkeypatch.setenv(key, value)
    get_settings.cache_clear()
    return get_settings()


# ================================================================== configuration & provider selection
def test_gmail_settings_and_provider_selection_keep_smtp_and_resend_intact():
    assert email_provider.build_provider(settings_for()) is None
    assert isinstance(
        email_provider.build_provider(settings_for(email_provider="resend", resend_api_key="re_key")),
        email_provider.ResendProvider,
    )
    assert email_provider.build_provider(settings_for(email_provider="smtp", smtp_username="u@gmail.com", smtp_password="pw")).name == "smtp"

    gmail_settings = settings_for(
        email_provider="gmail_api",
        gmail_client_id=CLIENT_ID,
        gmail_client_secret=CLIENT_SECRET,
        gmail_refresh_token=REFRESH_TOKEN,
        gmail_sender_email=SENDER,
    )
    assert gmail_settings.gmail_daily_limit == 400
    assert gmail_settings.effective_email_sender == SENDER
    built = email_provider.build_provider(gmail_settings)
    assert isinstance(built, email_gmail.GmailApiProvider) and built.name == "gmail_api"


@pytest.mark.parametrize(
    "missing",
    [
        {"gmail_client_secret": CLIENT_SECRET, "gmail_refresh_token": REFRESH_TOKEN, "gmail_sender_email": SENDER},
        {"gmail_client_id": CLIENT_ID, "gmail_refresh_token": REFRESH_TOKEN, "gmail_sender_email": SENDER},
        {"gmail_client_id": CLIENT_ID, "gmail_client_secret": CLIENT_SECRET, "gmail_sender_email": SENDER},
        {"gmail_client_id": CLIENT_ID, "gmail_client_secret": CLIENT_SECRET, "gmail_refresh_token": REFRESH_TOKEN},
        {"gmail_client_id": " ", "gmail_client_secret": CLIENT_SECRET, "gmail_refresh_token": REFRESH_TOKEN, "gmail_sender_email": SENDER},
    ],
)
def test_gmail_provider_requires_all_credentials_otherwise_disabled(missing):
    assert email_provider.build_provider(settings_for(email_provider="gmail_api", **missing)) is None


@pytest.mark.parametrize(
    "bad",
    [
        {"gmail_sender_email": "not-an-email"},
        {"gmail_sender_email": "ok@gmail.com\r\nBcc: evil@x.com"},
        {"gmail_client_id": "bad client id"},
        {"gmail_daily_limit": 0},
        {"gmail_daily_limit": 99999},
    ],
)
def test_unsafe_gmail_settings_are_rejected(bad):
    with pytest.raises(ValueError):
        settings_for(**bad)


def test_secrets_and_tokens_never_leak_in_repr_dumps_or_errors(fake_gmail_http):
    s = settings_for(
        email_provider="gmail_api",
        gmail_client_id=CLIENT_ID,
        gmail_client_secret=CLIENT_SECRET,
        gmail_refresh_token=REFRESH_TOKEN,
        gmail_sender_email=SENDER,
    )
    for text in (repr(s), str(s.model_dump())):
        assert CLIENT_SECRET not in text and REFRESH_TOKEN not in text

    p = email_provider.build_provider(s)
    assert CLIENT_ID not in repr(p) and CLIENT_SECRET not in repr(p) and REFRESH_TOKEN not in repr(p)

    # Even if an error echoes sensitive tokens back, they are scrubbed cleanly
    fake_gmail_http.send_responses.append(
        FakeResponse(400, {"error": {"message": f"bad secret {CLIENT_SECRET} token {REFRESH_TOKEN} and {ACCESS_TOKEN}-1"}})
    )
    with pytest.raises(PermanentEmailError) as exc_info:
        p.send(mail())
    err = str(exc_info.value)
    assert CLIENT_SECRET not in err and REFRESH_TOKEN not in err and ACCESS_TOKEN not in err


# ================================================================== OAuth token refresh & caching
def test_token_is_acquired_cached_and_refreshed_when_expired(fake_gmail_http, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(email_gmail.time, "monotonic", lambda: clock[0])

    fake_gmail_http.token_responses = [
        FakeResponse(200, {"access_token": "tok-first", "expires_in": 120, "scope": email_gmail.GMAIL_SEND_SCOPE}),
        FakeResponse(200, {"access_token": "tok-second", "expires_in": 3600, "scope": email_gmail.GMAIL_SEND_SCOPE}),
    ]
    p = provider()
    assert p.send(mail()).message_id == "gmail-msg-1"
    assert p.send(mail()).message_id == "gmail-msg-2"
    # Second send within expiry reuses cached token
    assert len(fake_gmail_http.token_calls) == 1
    assert fake_gmail_http.send_calls[0]["headers"]["Authorization"] == "Bearer tok-first"
    assert fake_gmail_http.send_calls[1]["headers"]["Authorization"] == "Bearer tok-first"

    # Advance past expiry buffer -> automatic refresh
    clock[0] += 100.0
    assert p.send(mail()).message_id == "gmail-msg-3"
    assert len(fake_gmail_http.token_calls) == 2
    assert fake_gmail_http.send_calls[2]["headers"]["Authorization"] == "Bearer tok-second"
    assert fake_gmail_http.token_calls[1]["data"]["grant_type"] == "refresh_token"
    assert fake_gmail_http.token_calls[1]["data"]["refresh_token"] == REFRESH_TOKEN


def test_http_401_triggers_single_refresh_then_succeeds(fake_gmail_http):
    fake_gmail_http.send_responses = [
        FakeResponse(401, {"error": {"message": "Invalid Credentials"}}),
        FakeResponse(200, {"id": "gmail-after-refresh"}),
    ]
    p = provider()
    res = p.send(mail())
    assert res.message_id == "gmail-after-refresh"
    assert len(fake_gmail_http.token_calls) == 2
    assert len(fake_gmail_http.send_calls) == 2


@pytest.mark.parametrize("oauth_err", ["invalid_grant", "invalid_client", "unauthorized_client"])
def test_revoked_or_expired_refresh_token_fails_permanently(fake_gmail_http, oauth_err):
    fake_gmail_http.token_responses = [FakeResponse(400, {"error": oauth_err, "error_description": "Token has been expired or revoked."})]
    with pytest.raises(PermanentEmailError):
        provider().send(mail())
    assert fake_gmail_http.send_calls == []


def test_wrong_oauth_scope_fails_permanently(fake_gmail_http):
    fake_gmail_http.token_responses = [
        FakeResponse(200, {"access_token": "tok-ro", "expires_in": 3600, "scope": "https://www.googleapis.com/auth/gmail.readonly"})
    ]
    with pytest.raises(PermanentEmailError):
        provider().send(mail())


def test_oauth_network_failure_is_temporary(fake_gmail_http):
    fake_gmail_http.token_responses = [requests.ConnectionError("dns failure")]
    with pytest.raises(TemporaryEmailError):
        provider().send(mail())


# ================================================================== MIME encoding & message delivery
def test_send_encodes_multipart_mime_with_html_plain_text_and_headers(fake_gmail_http):
    res = provider().send(mail(subject="Welcome 🎉", html="<h1>Hi</h1><img src='cid:lumo'>", text="Hi plain"))
    assert res.provider == "gmail_api" and res.message_id == "gmail-msg-1"

    sent = fake_gmail_http.send_calls[0]["json"]["raw"]
    raw_bytes = base64.urlsafe_b64decode(sent.encode("ascii"))
    parsed = std_email.message_from_bytes(raw_bytes)
    assert parsed["From"] == SENDER
    assert parsed["To"] == "learner@example.com"
    assert "Welcome" in parsed["Subject"]
    assert parsed["Reply-To"] == "support@lingotrack.test"
    assert parsed["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    assert "lingotrack-gmail-1" in parsed["Message-ID"]

    parts = {part.get_content_type(): part.get_payload(decode=True) for part in parsed.walk() if not part.is_multipart()}
    assert b"Hi plain" in parts["text/plain"]
    assert b"<h1>Hi</h1>" in parts["text/html"]
    assert parts["image/png"] == b"\x89PNG\r\n\x1a\nfakepng"


def test_http_200_without_message_id_does_not_trigger_duplicate_retry(fake_gmail_http):
    fake_gmail_http.send_responses = [FakeResponse(200, {})]
    res = provider().send(mail(idempotency_key="lingotrack-dup-safe"))
    assert res.provider == "gmail_api" and res.message_id.startswith("gmail-accepted-")


# ================================================================== Error mapping & retry handling
@pytest.mark.parametrize(
    ("resp", "expected_exc"),
    [
        (FakeResponse(429, {"error": {"message": "Too Many Requests"}}, headers={"Retry-After": "120"}), TemporaryEmailError),
        (FakeResponse(403, {"error": {"errors": [{"reason": "rateLimitExceeded"}], "message": "User-rate limit"}}), TemporaryEmailError),
        (FakeResponse(403, {"error": {"errors": [{"reason": "dailyLimitExceeded"}], "message": "Daily Limit Exceeded"}}), DailyQuotaExceededError),
        (FakeResponse(503, {"error": {"message": "Backend Error"}}), TemporaryEmailError),
        (FakeResponse(403, {"error": {"errors": [{"reason": "insufficientPermissions"}], "message": "Insufficient Permission"}}), PermanentEmailError),
        (FakeResponse(400, {"error": {"message": "Invalid To header"}}), PermanentEmailError),
    ],
)
def test_gmail_api_errors_map_to_temporary_quota_or_permanent(fake_gmail_http, resp, expected_exc):
    fake_gmail_http.send_responses = [resp]
    with pytest.raises(expected_exc):
        provider().send(mail())


def test_rate_limit_retries_with_backoff_and_succeeds_without_duplicate(gmail_on, client, session_factory, fake_gmail_http):
    login(client, "alice-token")
    onboard(client)
    uid = uuid.UUID(user_id(session_factory, "google-sub-alice"))
    opt_in(session_factory)

    fake_gmail_http.send_responses = [
        FakeResponse(429, {"error": {"message": "rate limit"}}, headers={"Retry-After": "90"}),
        FakeResponse(200, {"id": "gmail-recovered-42"}),
    ]
    now = datetime(2026, 10, 20, 10, 0, tzinfo=timezone.utc)
    with session_factory() as db:
        row = email_service.emit(db, StreakMilestone(user_id=uid, days=7, streak_start=date(2026, 1, 1), xp_total=200), gmail_on, now=now)
        assert email_service.deliver(db, row.id, gmail_on, now=now) == "retrying"
        assert email_service.deliver(db, row.id, gmail_on, now=now + timedelta(seconds=60)) == "not_claimed"  # Retry-After=90 respected
        assert email_service.deliver(db, row.id, gmail_on, now=now + timedelta(seconds=95)) == "accepted"
        db.refresh(row)
        assert row.provider == "gmail_api" and row.provider_message_id == "gmail-recovered-42"
        assert row.attempts == 2 and len(fake_gmail_http.send_calls) == 2


# ================================================================== Persistent daily limit & concurrency
def test_persistent_daily_limit_defers_excess_to_next_utc_day(gmail_on, client, session_factory, fake_gmail_http, monkeypatch):
    monkeypatch.setenv("GMAIL_DAILY_LIMIT", "2")
    monkeypatch.setenv("EMAIL_MAX_NONESSENTIAL_PER_DAY", "10")
    get_settings.cache_clear()
    settings = get_settings()

    login(client, "alice-token")
    onboard(client)
    uid = uuid.UUID(user_id(session_factory, "google-sub-alice"))
    opt_in(session_factory)

    now = datetime(2026, 10, 20, 14, 0, tzinfo=timezone.utc)
    with session_factory() as db:
        db.execute(delete(EmailDelivery))  # clear welcome queued during test login so quota test starts at 0
        db.commit()
        r1 = email_service.emit(db, UserRegistered(user_id=uid), settings, now=now)
        r2 = email_service.emit(db, StreakMilestone(user_id=uid, days=3, streak_start=date(2026, 1, 1), xp_total=100), settings, now=now)
        r3 = email_service.emit(db, AchievementEarned(user_id=uid, code="first_10", name="First 10", description="Nice", icon="star", earned_count=1, total_count=5, xp_total=120), settings, now=now)
        counts = email_service.run_due(db, settings, now=now)
        assert counts["accepted"] == 2 and counts["retrying"] == 1
        assert len(fake_gmail_http.send_calls) == 2

        db.refresh(r1)
        db.refresh(r2)
        db.refresh(r3)
        assert r1.status == "accepted" and r2.status == "accepted"
        assert r3.status == "retrying" and r3.attempts == 0
        assert r3.next_attempt_at.replace(tzinfo=timezone.utc) == datetime(2026, 10, 21, 0, 0, tzinfo=timezone.utc)

    # Fresh DB session verifies persistence across restarts and resets automatically next UTC day
    with session_factory() as db:
        assert email_service.gmail_daily_used(db, now=now) == 2
        assert email_service.deliver(db, r3.id, settings, now=now + timedelta(hours=2)) == "not_claimed"
        next_day = datetime(2026, 10, 21, 0, 1, tzinfo=timezone.utc)
        assert email_service.deliver(db, r3.id, settings, now=next_day) == "accepted"
        assert len(fake_gmail_http.send_calls) == 3


def test_concurrent_workers_strictly_respect_daily_limit(gmail_on, fake_gmail_http, monkeypatch, tmp_path):
    monkeypatch.setenv("GMAIL_DAILY_LIMIT", "3")
    get_settings.cache_clear()
    settings = get_settings()

    db_path = tmp_path / "concurrent_gmail.db"
    engine = create_engine(f"sqlite:///{db_path}", connect_args={"check_same_thread": False, "timeout": 30})
    Base.metadata.create_all(engine)
    concurrent_factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

    now = datetime(2026, 10, 20, 15, 0, tzinfo=timezone.utc)
    uid = uuid.uuid4()
    ids: list[uuid.UUID] = []
    with concurrent_factory() as db:
        db.add(User(id=uid, google_sub="sub-concurrent", email="alice@example.com", name="Alice"))
        for i in range(6):
            row = EmailDelivery(
                id=uuid.uuid4(),
                idempotency_key=f"concurrent-gmail-{i}",
                user_id=uid,
                recipient_email=f"learner{i}@example.com",
                event_type="user.registered",
                template="welcome",
                category="transactional",
                payload={"recipient_name": f"User {i}"},
                status="queued",
                attempts=0,
                next_attempt_at=now,
                created_at=now,
                updated_at=now,
            )
            db.add(row)
            ids.append(row.id)
        db.commit()

    def worker(delivery_id: uuid.UUID) -> str:
        with concurrent_factory() as db:
            return email_service.deliver(db, delivery_id, settings, now=now)

    try:
        with ThreadPoolExecutor(max_workers=6) as pool:
            outcomes = list(pool.map(worker, ids))
    finally:
        engine.dispose()

    assert outcomes.count("accepted") == 3
    assert outcomes.count("retrying") == 3
    assert len(fake_gmail_http.send_calls) == 3


# ================================================================== Templates, preferences, admin & CLI integration
def test_templates_preferences_admin_overview_and_cli_with_gmail_api(gmail_on, client, session_factory, fake_gmail_http, caplog):
    with caplog.at_level(logging.DEBUG):
        login(client, "alice-token")
        onboard(client)
        uid = uuid.UUID(user_id(session_factory, "google-sub-alice"))
        opt_in(session_factory)

        # Inactivity reminder + inline Lumo image sent cleanly via Gmail API
        with session_factory() as db:
            rem = email_service.emit(
                db,
                LearnerInactive(user_id=uid, days_inactive=4, last_active_on=date(2026, 10, 16), xp_total=50, longest_streak=3, language_name="German"),
                gmail_on,
            )
            assert email_service.deliver(db, rem.id, gmail_on) == "accepted"

    raw_bytes = base64.urlsafe_b64decode(fake_gmail_http.send_calls[0]["json"]["raw"].encode("ascii"))
    parsed = std_email.message_from_bytes(raw_bytes)
    parts = [p for p in parsed.walk() if not p.is_multipart()]
    assert any(p.get_content_type() == "image/png" for p in parts)  # inline Lumo attached for Gmail API
    text_body = b"".join(p.get_payload(decode=True) or b"" for p in parts if p.get_content_type() == "text/plain").decode()
    assert "German" in text_body

    # Preferences respected for future reminders
    assert client.put("/settings/email-preferences", json={"reminders": False}).status_code == 200
    with session_factory() as db:
        suppressed = email_service.emit(db, LearnerInactive(user_id=uid, days_inactive=5, last_active_on=date(2026, 10, 21), xp_total=50, longest_streak=3, language_name="German"), gmail_on)
        assert suppressed.status == "suppressed"

    # Admin overview shows gmail_api provider without exposing secrets
    as_admin(client, session_factory)
    resp = client.get("/admin/email/overview")
    assert resp.status_code == 200
    body = resp.json()
    assert body["provider"] == {
        "name": "gmail_api",
        "configured": True,
        "sender": SENDER,
        "webhook_secret_set": False,
        "confirms_delivery": False,
        "app_base_url": "https://app.test",
    }
    dump = str(body) + caplog.text
    assert CLIENT_SECRET not in dump and REFRESH_TOKEN not in dump and ACCESS_TOKEN not in dump

    # Controlled CLI send-test works against mocked Gmail API
    from app.cli_email import main

    assert main(["send-test", "--to", "test@example.com", "--template", "welcome"]) == 2
    assert main(["send-test", "--to", "test@example.com", "--template", "welcome", "--yes-send-real-email"]) == 0
