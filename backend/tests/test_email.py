"""Email automation: rendering, escaping, events, idempotency, retries, preferences, webhooks, admin, scheduling.

MOCKED: SQLite + fake Google + MockProvider / a stubbed requests.post. No test can reach a real email provider.
"""
import base64
import hashlib
import hmac
import json
import re
import time
import uuid
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
import requests
from sqlalchemy import select

from app.core.config import Settings, get_settings
from app.models.achievement import Achievement
from app.models.email import EmailDelivery, EmailPreference, EmailSuppression
from app.models.user import User
from app.services import email_provider, email_service, email_templates, email_triggers
from app.services.email_events import (
    AchievementEarned, CourseCompleted, LearnerInactive, StreakMilestone, UserRegistered,
)
from app.services.email_provider import MockProvider, PermanentEmailError, TemporaryEmailError
from app.services.email_tokens import make_unsubscribe_token, read_unsubscribe_token
from tests.admin_fixtures import as_admin, as_learner, user_id
from tests.auth_fixtures import ALICE, BOB, client, session_factory, verifier  # noqa: F401
from tests.content_fixtures import login, onboard

SECRET_KEY = b"webhook-signing-key-bytes-0123456789"
WEBHOOK_SECRET = "whsec_" + base64.b64encode(SECRET_KEY).decode()
API_KEY = "re_test_key_must_never_leak_123"


@pytest.fixture
def email_on(monkeypatch):
    """Email enabled with a (mock) Resend configuration. Request this fixture BEFORE `client`."""
    for key, value in {
        "EMAIL_PROVIDER": "resend", "RESEND_API_KEY": API_KEY, "RESEND_WEBHOOK_SECRET": WEBHOOK_SECRET,
        "APP_BASE_URL": "https://app.test", "EMAIL_FROM": "LingoTrack <hello@mail.test>", "EMAIL_DISPATCH": "none",
    }.items():
        monkeypatch.setenv(key, value)
    get_settings.cache_clear()
    return get_settings()


def settings_for(**env) -> Settings:
    return Settings(**{"database_url": "postgresql://u:p@localhost/db", "google_client_id": "x", "jwt_secret": "s" * 40, **env})


def opt_in(factory, sub="google-sub-alice", achievements=True, reminders=True):
    """Store an explicit email choice (the default for every user with no stored choice is ON)."""
    with factory() as db:
        uid = db.scalar(select(User.id).where(User.google_sub == sub))
        db.merge(EmailPreference(user_id=uid, achievements=achievements, reminders=reminders))
        db.commit()


def rows(factory) -> list[EmailDelivery]:
    with factory() as db:
        return list(db.scalars(select(EmailDelivery).order_by(EmailDelivery.created_at)))


def get_user(factory, sub="google-sub-alice") -> User:
    with factory() as db:
        return db.scalar(select(User).where(User.google_sub == sub))


# ================================================================== configuration
def test_app_base_url_must_be_an_origin():
    assert settings_for(app_base_url="https://app.example.com/").app_base_url == "https://app.example.com"
    for bad in ("app.example.com", "ftp://x.com", "https://x.com/path", "https://x.com/?a=1", "javascript:alert(1)"):
        with pytest.raises(ValueError):
            settings_for(app_base_url=bad)


def test_sender_addresses_reject_header_injection():
    assert settings_for(email_from="LingoTrack <hello@mail.test>").email_from == "LingoTrack <hello@mail.test>"
    with pytest.raises(ValueError):
        settings_for(email_from="a@b.com\r\nBcc: evil@x.com")
    with pytest.raises(ValueError):
        settings_for(email_from="not an address")


def test_streak_milestones_and_counts_are_validated():
    assert settings_for(email_streak_milestones="30, 7,7,3").streak_milestones == [3, 7, 30]
    for bad in ("", "a,b", "1", "9999"):
        with pytest.raises(ValueError):
            settings_for(email_streak_milestones=bad)
    with pytest.raises(ValueError):
        settings_for(email_max_attempts=0)


# ================================================================== templates
S = settings_for(app_base_url="https://app.test")
EVIL = '<script>alert("x")</script> & "quotes" \' <img src=x onerror=1>'


@pytest.mark.parametrize("name", sorted(email_templates.SAMPLE_PAYLOADS))
def test_every_template_renders_responsive_html_with_a_text_alternative(name):
    unsubscribe = None if name == "welcome" else "https://app.test/unsubscribe?t=abc"
    out = email_templates.render(name, email_templates.SAMPLE_PAYLOADS[name], S, unsubscribe_url=unsubscribe, sample=True)
    html = out.html
    assert html.startswith("<!DOCTYPE html>") and 'lang="en"' in html
    assert 'name="viewport"' in html and "@media only screen and (max-width:620px)" in html  # mobile breakpoint
    assert 'width="600"' in html and "max-width:600px" in html and html.count('role="presentation"') >= 4  # table layout
    assert "<script" not in html.lower() and "javascript:" not in html.lower()
    assert 'style="' in html and "<link" not in html and "@import" not in html  # inline CSS, no external CSS
    assert re.search(r'<img [^>]*alt="[^"]+"', html)  # every picture has alt text
    assert "https://app.test/email/lumo.png" in html
    assert "SAMPLE DATA" in html and "SAMPLE DATA" in out.text  # previews are always labelled
    assert out.text.strip() and "<" not in out.text.replace("<hello", "")  # plain text carries no markup
    assert "Unsubscribe" in html if unsubscribe else "Unsubscribe" not in html


@pytest.mark.parametrize("name", sorted(email_templates.SAMPLE_PAYLOADS))
def test_cta_links_are_absolute_urls_from_the_app_base_url(name):
    out = email_templates.render(name, email_templates.SAMPLE_PAYLOADS[name], S)
    links = re.findall(r'href="([^"]+)"', out.html)
    assert links and all(link.startswith("https://app.test/") for link in links)
    assert not re.search(r"token|session|secret|password", " ".join(links), re.I)
    assert re.search(r"https://app\.test/app\S*", out.text)  # the same CTA is in the text part


def test_user_supplied_values_are_escaped_everywhere():
    payload = {**email_templates.SAMPLE_PAYLOADS["achievement_milestone"], "name": EVIL, "description": EVIL, "recipient_name": EVIL}
    out = email_templates.render("achievement_milestone", payload, S, unsubscribe_url="https://app.test/unsubscribe?t=x")
    assert "<script>" not in out.html and "<img src=x" not in out.html and "onerror=1>" not in out.html
    assert "&lt;script&gt;" in out.html
    welcome = email_templates.render("welcome", {"recipient_name": EVIL}, S)
    assert "<script>" not in welcome.html and "<img" in welcome.html  # only our own <img> (Lumo) remains
    assert welcome.html.count("<img") == 1


def test_subject_cannot_carry_header_injection():
    payload = {**email_templates.SAMPLE_PAYLOADS["welcome"], "recipient_name": "Eve\r\nBcc: evil@x.com"}
    subject = email_templates.render("welcome", payload, S).subject
    assert "\r" not in subject and "\n" not in subject


def test_missing_optional_data_still_renders_sensibly():
    out = email_templates.render("welcome", {}, S)
    assert "Hi there" in out.html and "Welcome to LingoTrack, there!" == out.subject
    streak = email_templates.render("streak_milestone", {"days": 100, "streak_start": "2026-01-01", "xp_total": 0}, S)
    assert "Next streak milestone" not in streak.html  # no milestone above 100: no invented progress bar
    achievement = {**email_templates.SAMPLE_PAYLOADS["achievement_milestone"], "icon": None}
    assert "First Steps" in email_templates.render("achievement_milestone", achievement, S).html


def test_progress_visuals_use_real_numbers_only():
    out = email_templates.render("achievement_milestone", email_templates.SAMPLE_PAYLOADS["achievement_milestone"], S)
    assert "3 of 12" in out.html and 'width="25%"' in out.html  # 3/12 = 25%
    streak = email_templates.render("streak_milestone", {"days": 7, "streak_start": "2026-01-01", "xp_total": 520}, S)
    assert "7 of 14 days" in streak.html and 'width="50%"' in streak.html
    assert email_templates.render("course_completed", email_templates.SAMPLE_PAYLOADS["course_completed"], S).html.count("100% complete") == 1


def test_unknown_template_is_rejected():
    with pytest.raises(ValueError):
        email_templates.render("nope", {}, S)


# ================================================================== registration event
def test_first_sign_in_queues_exactly_one_welcome_email_and_later_sign_ins_do_not(email_on, client, session_factory):
    login(client, "alice-token")
    sent = rows(session_factory)
    assert [(r.event_type, r.template, r.category, r.status) for r in sent] == [("user.registered", "welcome", "transactional", "queued")]
    assert sent[0].recipient_email == "alice@example.com" and sent[0].payload["recipient_name"] == "Alice"
    assert "alice@example.com" not in json.dumps(sent[0].payload)  # the address is never part of template data
    login(client, "alice-token")  # returning user: no "welcome back" and no second welcome
    login(client, "alice-token")
    assert len(rows(session_factory)) == 1


def test_each_user_gets_their_own_email_with_their_own_data(email_on, client, session_factory):
    login(client, "alice-token")
    login(client, "bob-token")
    by_email = {r.recipient_email: r for r in rows(session_factory)}
    assert by_email["alice@example.com"].payload["recipient_name"] == "Alice"
    assert by_email["bob@example.com"].payload["recipient_name"] == "Bob"
    assert "Bob" not in json.dumps(by_email["alice@example.com"].payload)


def test_with_email_disabled_registration_is_recorded_as_skipped_and_nothing_is_sent(client, session_factory):
    assert login(client, "alice-token")["email"] == "alice@example.com"
    (row,) = rows(session_factory)
    assert row.status == "skipped" and "not configured" in row.last_error and row.next_attempt_at is None


def test_a_failure_while_recording_the_event_never_breaks_sign_in(email_on, client, monkeypatch):
    monkeypatch.setattr(email_service, "emit", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("db down")))
    assert client.post("/auth/google", json={"credential": "alice-token"}).status_code == 200


def test_registration_request_does_not_wait_for_delivery(email_on, client, session_factory, monkeypatch):
    sent = []
    monkeypatch.setattr(email_provider.ResendProvider, "send", lambda self, e: sent.append(e))  # would be a real call
    login(client, "alice-token")
    assert sent == []  # dispatch is "none" here and, in production, runs on a background thread after commit


# ================================================================== idempotency and delivery
def _registered_row(factory, sub="google-sub-alice"):
    with factory() as db:
        user = db.scalar(select(User).where(User.google_sub == sub))
        return email_service.emit(db, UserRegistered(user_id=user.id)), user.id


def test_the_same_event_can_never_queue_twice(email_on, client, session_factory):
    login(client, "alice-token")
    uid = user_id(session_factory, "google-sub-alice")
    with session_factory() as db:
        first = email_service.emit(db, UserRegistered(user_id=uid))
        again = email_service.emit(db, UserRegistered(user_id=uid))
        assert first.id == again.id
    assert len(rows(session_factory)) == 1


def test_delivery_marks_accepted_not_delivered(email_on, client, session_factory):
    login(client, "alice-token")
    provider = MockProvider()
    with session_factory() as db:
        row = db.scalar(select(EmailDelivery))
        assert email_service.deliver(db, row.id, email_on, provider) == "accepted"
        db.refresh(row)
        assert row.status == "accepted" and row.provider_message_id == "mock-1" and row.delivered_at is None
        assert row.attempts == 1 and row.subject == "Welcome to LingoTrack, Alice!"
    (mail,) = provider.sent
    assert mail.to == "alice@example.com" and mail.html.startswith("<!DOCTYPE html>") and mail.text
    assert mail.headers == {}  # the welcome email is transactional: no unsubscribe header


def test_a_row_is_claimed_once_so_a_second_worker_cannot_double_send(email_on, client, session_factory):
    login(client, "alice-token")
    provider = MockProvider()
    with session_factory() as db:
        row = db.scalar(select(EmailDelivery))
        assert email_service.deliver(db, row.id, email_on, provider) == "accepted"
        assert email_service.deliver(db, row.id, email_on, provider) == "not_claimed"
    assert len(provider.sent) == 1


def test_temporary_failures_are_retried_with_backoff_then_succeed(email_on, client, session_factory):
    login(client, "alice-token")
    provider = MockProvider(fail_with=TemporaryEmailError("provider unavailable"), failures=2)
    now = datetime.now(timezone.utc)
    with session_factory() as db:
        row = db.scalar(select(EmailDelivery))
        assert email_service.deliver(db, row.id, email_on, provider, now) == "retrying"
        db.refresh(row)
        assert row.attempts == 1 and row.last_error == "provider unavailable"
        assert row.next_attempt_at.replace(tzinfo=timezone.utc) > now
        assert email_service.deliver(db, row.id, email_on, provider, now + timedelta(seconds=30)) == "not_claimed"  # not due yet
        assert email_service.deliver(db, row.id, email_on, provider, now + timedelta(minutes=2)) == "retrying"
        assert email_service.deliver(db, row.id, email_on, provider, now + timedelta(hours=1)) == "accepted"
        db.refresh(row)
        assert row.attempts == 3 and row.status == "accepted"


def test_attempts_are_capped_and_the_row_ends_failed(email_on, client, session_factory):
    login(client, "alice-token")
    provider = MockProvider(fail_with=TemporaryEmailError("timeout"), failures=-1)
    now = datetime.now(timezone.utc)
    with session_factory() as db:
        row = db.scalar(select(EmailDelivery))
        statuses = [email_service.deliver(db, row.id, email_on, provider, now + timedelta(days=i)) for i in range(email_on.email_max_attempts)]
        db.refresh(row)
    assert statuses == ["retrying"] * (email_on.email_max_attempts - 1) + ["failed"]
    assert row.status == "failed" and "gave up" in row.last_error and row.provider_message_id is None


def test_permanent_failure_is_not_retried(email_on, client, session_factory):
    login(client, "alice-token")
    provider = MockProvider(fail_with=PermanentEmailError("the provider rejected the email (HTTP 422)"), failures=-1)
    with session_factory() as db:
        row = db.scalar(select(EmailDelivery))
        assert email_service.deliver(db, row.id, email_on, provider) == "failed"
        assert email_service.deliver(db, row.id, email_on, provider) == "not_claimed"
        db.refresh(row)
        assert row.attempts == 1 and row.next_attempt_at is None


def test_invalid_recipient_is_recorded_as_failed_without_calling_the_provider(email_on, client, session_factory):
    login(client, "alice-token")
    with session_factory() as db:
        user = db.scalar(select(User))
        user.email = "not-an-address"
        db.commit()
        row = email_service.emit(db, CourseCompleted(
            user_id=user.id, course_id=uuid.uuid4(), course_title="C", language_name="German", level="A1", units_completed=1, xp_total=1))
        assert row.status == "failed" and row.last_error == "invalid recipient address"


def test_worker_sends_due_rows_and_recovers_a_crashed_send(email_on, client, session_factory):
    login(client, "alice-token")
    provider = MockProvider()
    with session_factory() as db:
        row = db.scalar(select(EmailDelivery))
        row.status, row.updated_at = "sending", datetime.now(timezone.utc) - timedelta(hours=1)  # a worker died mid-send
        db.commit()
        counts = email_service.run_due(db, email_on, provider)
        assert counts["recovered"] == 1 and counts["accepted"] == 1
    assert len(provider.sent) == 1


def test_delivery_is_skipped_if_the_template_is_switched_off(monkeypatch, email_on, client, session_factory):
    login(client, "alice-token")
    monkeypatch.setenv("EMAIL_DISABLED_TEMPLATES", "welcome")
    get_settings.cache_clear()
    provider = MockProvider()
    with session_factory() as db:
        row = db.scalar(select(EmailDelivery))
        assert email_service.deliver(db, row.id, get_settings(), provider) == "skipped"
    assert provider.sent == []


# ================================================================== the Resend provider (HTTP stubbed)
class FakeResponse:
    def __init__(self, status, body=None):
        self.status_code, self._body = status, body

    def json(self):
        if self._body is None:
            raise ValueError("no body")
        return self._body


def _mail():
    return email_provider.OutgoingEmail(to="a@b.com", subject="s", html="<p>x</p>", text="x", idempotency_key="k-1")


def test_resend_success_sends_key_in_header_and_returns_message_id(monkeypatch):
    seen = {}

    def post(url, json, headers, timeout):
        seen.update(url=url, json=json, headers=headers, timeout=timeout)
        return FakeResponse(200, {"id": "msg_123"})

    monkeypatch.setattr(requests, "post", post)
    result = email_provider.ResendProvider(API_KEY, "LingoTrack <hello@mail.test>").send(_mail())
    assert result.message_id == "msg_123" and result.provider == "resend"
    assert seen["headers"]["Authorization"] == f"Bearer {API_KEY}" and seen["headers"]["Idempotency-Key"] == "k-1"
    assert API_KEY not in seen["url"] and seen["json"]["from"] == "LingoTrack <hello@mail.test>" and seen["timeout"] > 0
    assert seen["json"]["html"] and seen["json"]["text"]  # multipart: both parts are sent


@pytest.mark.parametrize("status,error", [(429, TemporaryEmailError), (500, TemporaryEmailError), (503, TemporaryEmailError),
                                          (400, PermanentEmailError), (401, PermanentEmailError), (422, PermanentEmailError)])
def test_resend_status_codes_map_to_retry_or_permanent(monkeypatch, status, error):
    monkeypatch.setattr(requests, "post", lambda *a, **k: FakeResponse(status, {"name": "validation_error"}))
    with pytest.raises(error) as caught:
        email_provider.ResendProvider(API_KEY, "a@b.com").send(_mail())
    assert API_KEY not in str(caught.value)


def test_resend_timeouts_and_network_errors_are_temporary_and_leak_nothing(monkeypatch):
    def boom(*a, **k):
        raise requests.Timeout(f"timed out calling with Authorization: Bearer {API_KEY}")

    monkeypatch.setattr(requests, "post", boom)
    with pytest.raises(TemporaryEmailError) as caught:
        email_provider.ResendProvider(API_KEY, "a@b.com").send(_mail())
    assert API_KEY not in str(caught.value) and caught.value.__cause__ is None


def test_resend_answer_without_an_id_is_not_treated_as_accepted(monkeypatch):
    monkeypatch.setattr(requests, "post", lambda *a, **k: FakeResponse(200, {"unexpected": True}))
    with pytest.raises(TemporaryEmailError):
        email_provider.ResendProvider(API_KEY, "a@b.com").send(_mail())


def test_build_provider_is_none_unless_fully_configured(monkeypatch):
    assert email_provider.build_provider(settings_for()) is None
    assert email_provider.build_provider(settings_for(email_provider="resend")) is None  # no key
    assert email_provider.build_provider(settings_for(email_provider="resend", resend_api_key="k")) is not None


# ================================================================== learning events
def _achievement(factory, threshold=5, code="first_steps"):
    with factory() as db:
        a = Achievement(code=code, name="First Steps", description="Answer 5 questions", metric="xp_total", threshold=threshold, icon="star")
        db.add(a)
        db.commit()
        return a.id


def test_a_new_achievement_queues_one_milestone_email_with_real_numbers(email_on, client, session_factory):
    onboard(client, "alice-token", unlock_all=False)
    opt_in(session_factory)
    _achievement(session_factory, code="a1")
    _achievement(session_factory, threshold=1, code="a2")
    with session_factory() as db:
        user = db.scalar(select(User))
        newly = list(db.scalars(select(Achievement).where(Achievement.code.in_(["a1", "a2"]))))
        email_triggers.after_learning_activity(db, user, newly)
        email_triggers.after_learning_activity(db, user, newly)  # the same activity processed twice: still one email
    milestone = [r for r in rows(session_factory) if r.event_type == "learning.milestone_reached"]
    assert len(milestone) == 1 and milestone[0].category == "achievement" and milestone[0].status == "queued"
    assert milestone[0].payload["code"] == "a1" and milestone[0].payload["xp_total"] == 0  # the biggest badge; XP from stored data


def test_learning_triggers_do_nothing_when_email_is_not_configured(client, session_factory):
    onboard(client, "alice-token", unlock_all=False)
    opt_in(session_factory)
    _achievement(session_factory)
    with session_factory() as db:
        user = db.scalar(select(User))
        email_triggers.after_learning_activity(db, user, list(db.scalars(select(Achievement))))
    assert [r.event_type for r in rows(session_factory)] == ["user.registered"]


def test_streak_milestones_send_once_per_streak(email_on, client, session_factory, monkeypatch):
    from app.services import dashboard

    onboard(client, "alice-token", unlock_all=False)
    opt_in(session_factory)
    today = dashboard.utc_now().date()
    monkeypatch.setattr(dashboard, "activity_days", lambda db, user: {today - timedelta(days=i) for i in range(3)})
    with session_factory() as db:
        user = db.scalar(select(User))
        email_triggers.after_learning_activity(db, user, [])
        email_triggers.after_learning_activity(db, user, [])
    streaks = [r for r in rows(session_factory) if r.event_type == "learning.streak_milestone_reached"]
    assert len(streaks) == 1 and streaks[0].payload["days"] == 3
    assert streaks[0].payload["streak_start"] == (today - timedelta(days=2)).isoformat()
    monkeypatch.setattr(dashboard, "activity_days", lambda db, user: {today - timedelta(days=i) for i in range(4)})  # 4 is no milestone
    with session_factory() as db:
        email_triggers.after_learning_activity(db, db.scalar(select(User)), [])
    assert len([r for r in rows(session_factory) if r.event_type == "learning.streak_milestone_reached"]) == 1


def test_course_completion_email_needs_every_unit_completed(email_on, client, session_factory, monkeypatch):
    from app.services import progress

    onboard(client, "alice-token", unlock_all=False)
    opt_in(session_factory)
    cid = uuid.uuid4()
    course = lambda done: SimpleNamespace(course_id=cid, title="German A1", level="A1", units_total=3, units_completed=done)  # noqa: E731
    monkeypatch.setattr(progress, "get_progress", lambda db, user, c: SimpleNamespace(courses=[course(2)]))
    with session_factory() as db:
        email_triggers.after_learning_activity(db, db.scalar(select(User)), [])
    assert not [r for r in rows(session_factory) if r.event_type == "learning.course_completed"]
    monkeypatch.setattr(progress, "get_progress", lambda db, user, c: SimpleNamespace(courses=[course(3)]))
    with session_factory() as db:
        for _ in range(2):
            email_triggers.after_learning_activity(db, db.scalar(select(User)), [])
    done = [r for r in rows(session_factory) if r.event_type == "learning.course_completed"]
    assert len(done) == 1 and done[0].payload["units_completed"] == 3 and done[0].payload["language_name"] == "German"


def test_daily_cap_limits_learning_emails_per_user(email_on, client, session_factory):
    login(client, "alice-token")
    opt_in(session_factory)
    uid = user_id(session_factory, "google-sub-alice")
    with session_factory() as db:
        results = [email_service.emit(db, StreakMilestone(user_id=uid, days=d, streak_start=date(2026, 1, 1), xp_total=1)) for d in (3, 7, 14)]
    assert [r.status for r in results] == ["queued", "queued", "skipped"]
    assert "daily limit" in results[2].last_error


# ================================================================== scheduled inactivity reminders
def _make_inactive(monkeypatch, days_ago):
    from app.services import dashboard

    today = dashboard.utc_now().date()
    monkeypatch.setattr(dashboard, "activity_days", lambda db, user: {today - timedelta(days=days_ago)} if days_ago is not None else set())


@pytest.mark.parametrize("days_ago,expected", [(1, 0), (2, 0), (3, 1), (10, 1), (60, 1), (61, 0), (None, 0)])
def test_inactivity_threshold_and_age_limits(email_on, client, session_factory, monkeypatch, days_ago, expected):
    onboard(client, "alice-token", unlock_all=False)
    opt_in(session_factory)
    _make_inactive(monkeypatch, days_ago)
    with session_factory() as db:
        lines = email_triggers.schedule_inactivity_reminders(db, email_on, apply=True)
    assert len(lines) == expected
    assert len([r for r in rows(session_factory) if r.event_type == "learning.inactive"]) == expected


def test_inactivity_dry_run_writes_nothing_and_the_threshold_is_configurable(email_on, client, session_factory, monkeypatch):
    onboard(client, "alice-token", unlock_all=False)
    opt_in(session_factory)
    _make_inactive(monkeypatch, 5)
    with session_factory() as db:
        assert "would remind" in email_triggers.schedule_inactivity_reminders(db, email_on)[0]
        strict = settings_for(email_inactivity_days=7)
        assert email_triggers.schedule_inactivity_reminders(db, strict) == []
    assert not [r for r in rows(session_factory) if r.event_type == "learning.inactive"]


def test_reminders_are_not_repeated_for_the_same_absence_or_too_close_together(email_on, client, session_factory, monkeypatch):
    onboard(client, "alice-token", unlock_all=False)
    opt_in(session_factory)
    _make_inactive(monkeypatch, 5)
    with session_factory() as db:
        assert len(email_triggers.schedule_inactivity_reminders(db, email_on, apply=True)) == 1
        assert email_triggers.schedule_inactivity_reminders(db, email_on, apply=True) == []  # nightly run: nothing new
    _make_inactive(monkeypatch, 9)  # a different last-active date (same absence would not be): still inside the min gap
    with session_factory() as db:
        assert email_triggers.schedule_inactivity_reminders(db, email_on, apply=True) == []
    assert len([r for r in rows(session_factory) if r.event_type == "learning.inactive"]) == 1


def test_reminders_respect_opt_outs(email_on, client, session_factory, monkeypatch):
    onboard(client, "alice-token", unlock_all=False)
    opt_in(session_factory)
    assert client.put("/settings/email-preferences", json={"reminders": False}).status_code == 200
    _make_inactive(monkeypatch, 5)
    with session_factory() as db:
        email_triggers.schedule_inactivity_reminders(db, email_on, apply=True)
    assert not [r for r in rows(session_factory) if r.event_type == "learning.inactive"]  # switched off: nothing is even recorded
    with session_factory() as db:
        user = db.scalar(select(User))
        row = email_service.emit(db, LearnerInactive(
            user_id=user.id, days_inactive=5, last_active_on=date(2026, 1, 1), xp_total=1, longest_streak=1, language_name="German"))
        assert row.status == "suppressed" and "switched off or unsubscribed" in row.last_error


# ================================================================== preferences, unsubscribe, suppression
def test_learning_emails_are_on_by_default_and_each_kind_can_be_switched_off(email_on, client):
    onboard(client, "alice-token", unlock_all=False)
    assert client.get("/settings/email-preferences").json() == {
        "achievements": True, "reminders": True, "decided": False, "unsubscribed": False, "notifications_enabled": True}
    out = client.put("/settings/email-preferences", json={"achievements": False}).json()
    assert out["achievements"] is False and out["reminders"] is True and out["decided"] is True  # one switch is not both
    out = client.put("/settings/email-preferences", json={"reminders": False}).json()
    assert out["achievements"] is False and out["reminders"] is False
    assert client.put("/settings/email-preferences", json={"achievements": True}).json()["achievements"] is True
    assert client.put("/settings/email-preferences", json={"nope": True}).status_code == 422
    assert client.put("/settings/email-preferences", json={"reminders": "yes"}).status_code == 422


def test_preferences_require_login_and_are_per_user(email_on, client):
    assert client.get("/settings/email-preferences").status_code == 401
    onboard(client, "alice-token", unlock_all=False)
    client.put("/settings/email-preferences", json={"achievements": False})
    onboard(client, "bob-token", learning="de", unlock_all=False)
    assert client.get("/settings/email-preferences").json()["achievements"] is True  # Alice's choice is not Bob's


def test_opting_out_suppresses_achievement_email_but_not_the_welcome(email_on, client, session_factory):
    login(client, "alice-token")  # welcome queued before any preference exists
    onboard(client, "alice-token", unlock_all=False)
    client.put("/settings/email-preferences", json={"achievements": False, "reminders": False})
    uid = user_id(session_factory, "google-sub-alice")
    with session_factory() as db:
        row = email_service.emit(db, StreakMilestone(user_id=uid, days=3, streak_start=date(2026, 1, 1), xp_total=1))
        welcome = db.scalar(select(EmailDelivery).where(EmailDelivery.template == "welcome"))
        assert row.status == "suppressed" and welcome.status == "queued"
        provider = MockProvider()
        assert email_service.deliver(db, welcome.id, email_on, provider) == "accepted"  # transactional ignores preferences


def test_the_existing_master_notifications_switch_is_respected(email_on, client, session_factory):
    onboard(client, "alice-token", unlock_all=False)
    opt_in(session_factory)
    assert client.put("/settings/preferences", json={"notifications_enabled": False}).status_code == 200
    uid = user_id(session_factory, "google-sub-alice")
    with session_factory() as db:
        assert email_service.emit(db, StreakMilestone(user_id=uid, days=3, streak_start=date(2026, 1, 1), xp_total=1)).status == "suppressed"


def test_preferences_changed_after_queueing_still_stop_the_send(email_on, client, session_factory):
    onboard(client, "alice-token", unlock_all=False)
    opt_in(session_factory)
    uid = user_id(session_factory, "google-sub-alice")
    with session_factory() as db:
        row = email_service.emit(db, StreakMilestone(user_id=uid, days=3, streak_start=date(2026, 1, 1), xp_total=1))
        assert row.status == "queued"
    client.put("/settings/email-preferences", json={"achievements": False})
    provider = MockProvider()
    with session_factory() as db:
        assert email_service.deliver(db, row.id, email_on, provider) == "suppressed"
    assert provider.sent == []


def test_nonessential_emails_carry_a_working_one_click_unsubscribe(email_on, client, session_factory):
    onboard(client, "alice-token", unlock_all=False)
    opt_in(session_factory)
    uid = user_id(session_factory, "google-sub-alice")
    provider = MockProvider()
    with session_factory() as db:
        row = email_service.emit(db, StreakMilestone(user_id=uid, days=3, streak_start=date(2026, 1, 1), xp_total=1))
        email_service.deliver(db, row.id, email_on, provider)
    (mail,) = provider.sent
    assert mail.headers["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    post_url = re.search(r"<(https://app\.test/api/email/unsubscribe-one-click\?t=[^>]+)>", mail.headers["List-Unsubscribe"]).group(1)
    assert "Unsubscribe" in mail.html and "Unsubscribe:" in mail.text
    assert client.post(post_url.replace("https://app.test/api", "")).json() == {"unsubscribed": True}
    assert client.get("/settings/email-preferences").json()["unsubscribed"] is True
    with session_factory() as db:
        assert email_service.emit(db, StreakMilestone(user_id=uid, days=7, streak_start=date(2026, 1, 1), xp_total=1)).status == "suppressed"
    # choosing something again is an explicit re-subscribe
    assert client.put("/settings/email-preferences", json={"achievements": True}).json()["unsubscribed"] is False


def test_existing_users_with_no_preference_row_receive_learning_emails(email_on, client, session_factory):
    login(client, "alice-token")  # an "existing user": signed in before any preference was ever stored
    uid = user_id(session_factory, "google-sub-alice")
    with session_factory() as db:
        assert db.scalar(select(EmailPreference)) is None
        row = email_service.emit(db, StreakMilestone(user_id=uid, days=3, streak_start=date(2026, 1, 1), xp_total=1))
        assert row.status == "queued"
        provider = MockProvider()
        assert email_service.deliver(db, row.id, email_on, provider) == "accepted"
    assert len(provider.sent) == 1


def test_welcome_email_is_an_account_message_and_does_not_need_learning_email_consent(email_on, client, session_factory):
    login(client, "alice-token")
    provider = MockProvider()
    with session_factory() as db:
        welcome = db.scalar(select(EmailDelivery).where(EmailDelivery.template == "welcome"))
        assert db.scalar(select(EmailPreference)) is None
        assert email_service.deliver(db, welcome.id, email_on, provider) == "accepted"
    (mail,) = provider.sent
    assert "Welcome to LingoTrack" in mail.subject and "Unsubscribe" not in mail.html  # purely a getting-started message


def test_switching_off_one_kind_does_not_switch_off_the_other(email_on, client, session_factory):
    onboard(client, "alice-token", unlock_all=False)
    client.put("/settings/email-preferences", json={"reminders": False})
    uid = user_id(session_factory, "google-sub-alice")
    with session_factory() as db:
        milestone = email_service.emit(db, StreakMilestone(user_id=uid, days=3, streak_start=date(2026, 1, 1), xp_total=1))
        reminder = email_service.emit(db, LearnerInactive(
            user_id=uid, days_inactive=5, last_active_on=date(2026, 1, 1), xp_total=1, longest_streak=1, language_name="German"))
    assert milestone.status == "queued" and reminder.status == "suppressed"


def test_learning_triggers_record_nothing_for_a_learner_who_unsubscribed(email_on, client, session_factory, monkeypatch):
    from app.services import dashboard

    onboard(client, "alice-token", unlock_all=False)
    uid = uuid.UUID(user_id(session_factory, "google-sub-alice"))
    with session_factory() as db:
        email_service.unsubscribe_all(db, uid)
    _achievement(session_factory, threshold=1)
    today = dashboard.utc_now().date()
    monkeypatch.setattr(dashboard, "activity_days", lambda db, user: {today - timedelta(days=i) for i in range(3)})
    with session_factory() as db:
        user = db.scalar(select(User))
        email_triggers.after_learning_activity(db, user, list(db.scalars(select(Achievement))))
    assert [r.event_type for r in rows(session_factory)] == ["user.registered"]  # no learning event, no stored personal data


def test_inactivity_run_reminds_everyone_except_those_who_opted_out_and_reports_the_counts(email_on, client, session_factory, monkeypatch):
    onboard(client, "alice-token", unlock_all=False)
    _make_inactive(monkeypatch, 5)
    stats: dict = {}
    with session_factory() as db:
        lines = email_triggers.schedule_inactivity_reminders(db, email_on, stats=stats)  # dry run, no stored choice
    assert stats == {"inactive": 1, "no_consent": 0, "too_soon": 0, "qualifying": 1} and "would remind" in lines[0]
    assert [r.event_type for r in rows(session_factory)] == ["user.registered"]  # a dry run records nothing
    client.put("/settings/email-preferences", json={"reminders": False})
    stats = {}
    with session_factory() as db:
        assert email_triggers.schedule_inactivity_reminders(db, email_on, apply=True, stats=stats) == []
    assert stats == {"inactive": 1, "no_consent": 1, "too_soon": 0, "qualifying": 0}
    assert [r.event_type for r in rows(session_factory)] == ["user.registered"]


def test_unsubscribing_needs_an_explicit_opt_in_to_restart(email_on, client, session_factory):
    onboard(client, "alice-token", unlock_all=False)
    opt_in(session_factory)
    uid = uuid.UUID(user_id(session_factory, "google-sub-alice"))
    assert client.post("/email/unsubscribe", json={"token": make_unsubscribe_token(uid, email_on)}).status_code == 200
    out = client.get("/settings/email-preferences").json()
    assert out["unsubscribed"] is True
    with session_factory() as db:
        assert email_service.emit(db, StreakMilestone(user_id=uid, days=3, streak_start=date(2026, 1, 1), xp_total=1)).status == "suppressed"
    assert client.put("/settings/email-preferences", json={"achievements": True, "reminders": True}).json()["unsubscribed"] is False


def test_unsubscribe_tokens_cannot_be_forged_or_reused_across_users(email_on, client, session_factory):
    login(client, "alice-token")
    uid = uuid.UUID(user_id(session_factory, "google-sub-alice"))
    good = make_unsubscribe_token(uid, email_on)
    assert read_unsubscribe_token(good, email_on)[0] == uid
    forged_user = make_unsubscribe_token(uuid.uuid4(), email_on).rsplit(".", 1)[0] + "." + good.rsplit(".", 1)[1]
    for bad in ("", "x", good[:-2] + "AA", forged_user, good.replace("nonessential", "all")):
        assert read_unsubscribe_token(bad, email_on) is None
        assert client.post("/email/unsubscribe", json={"token": bad or "short-token-x"}).status_code in (400, 422)
    assert client.post("/email/unsubscribe", json={"token": make_unsubscribe_token(uuid.uuid4(), email_on)}).status_code == 400  # unknown user
    assert client.post("/email/unsubscribe", json={"token": good, "extra": 1}).status_code == 422
    assert client.post("/email/unsubscribe", json={"token": good}).json() == {"unsubscribed": True}
    assert client.post("/email/unsubscribe", json={"token": good}).json() == {"unsubscribed": True}  # idempotent
    with session_factory() as db:
        assert db.scalar(select(EmailPreference.unsubscribed_at)) is not None


# ================================================================== webhooks
def sign(body: bytes, msg_id="msg_evt_1", timestamp=None, key=SECRET_KEY) -> dict:
    timestamp = str(int(timestamp if timestamp is not None else time.time()))
    mac = base64.b64encode(hmac.new(key, f"{msg_id}.{timestamp}.".encode() + body, hashlib.sha256).digest()).decode()
    return {"svix-id": msg_id, "svix-timestamp": timestamp, "svix-signature": f"v1,{mac}", "content-type": "application/json"}


def event(type_, message_id, **data) -> bytes:
    return json.dumps({"type": type_, "data": {"email_id": message_id, **data}}).encode()


def _accepted(factory, client, provider=None):
    login(client, "alice-token")
    with factory() as db:
        row = db.scalar(select(EmailDelivery))
        email_service.deliver(db, row.id, get_settings(), provider or MockProvider())
        return row.id


def test_webhook_rejects_missing_wrong_old_and_tampered_signatures(email_on, client, session_factory):
    _accepted(session_factory, client)
    body = event("email.delivered", "mock-1")
    assert client.post("/email/webhooks/resend", content=body).status_code == 401
    assert client.post("/email/webhooks/resend", content=body, headers=sign(body, key=b"another-secret-key-0123456789ab")).status_code == 401
    assert client.post("/email/webhooks/resend", content=body, headers=sign(body, timestamp=time.time() - 3600)).status_code == 401  # replay
    assert client.post("/email/webhooks/resend", content=body + b" ", headers=sign(body)).status_code == 401  # body changed
    assert rows(session_factory)[0].status == "accepted"


def test_webhook_without_a_configured_secret_rejects_everything(client):
    body = event("email.delivered", "x")
    assert client.post("/email/webhooks/resend", content=body, headers=sign(body)).status_code == 401


def test_delivered_event_is_recorded_only_when_the_provider_confirms(email_on, client, session_factory):
    _accepted(session_factory, client)
    assert rows(session_factory)[0].status == "accepted" and rows(session_factory)[0].delivered_at is None
    body = event("email.delivered", "mock-1")
    assert client.post("/email/webhooks/resend", content=body, headers=sign(body)).json() == {"status": "delivered"}
    row = rows(session_factory)[0]
    assert row.status == "delivered" and row.delivered_at is not None


def test_replayed_and_unknown_events_change_nothing(email_on, client, session_factory):
    _accepted(session_factory, client)
    body = event("email.delivered", "mock-1")
    assert client.post("/email/webhooks/resend", content=body, headers=sign(body)).json()["status"] == "delivered"
    assert client.post("/email/webhooks/resend", content=body, headers=sign(body)).json()["status"] == "duplicate"
    other = event("email.delivered", "does-not-exist")
    assert client.post("/email/webhooks/resend", content=other, headers=sign(other, msg_id="evt_2")).json()["status"] == "ignored"
    clicked = event("email.clicked", "mock-1")
    assert client.post("/email/webhooks/resend", content=clicked, headers=sign(clicked, msg_id="evt_3")).json()["status"] == "ignored"
    assert client.post("/email/webhooks/resend", content=b"not json", headers=sign(b"not json", msg_id="evt_4")).status_code == 400


def test_bounce_and_complaint_suppress_future_nonessential_sends(email_on, client, session_factory):
    _accepted(session_factory, client)
    body = event("email.bounced", "mock-1", bounce={"type": "Permanent"})
    assert client.post("/email/webhooks/resend", content=body, headers=sign(body)).json()["status"] == "bounced"
    assert rows(session_factory)[0].status == "bounced"
    with session_factory() as db:
        assert db.get(EmailSuppression, "alice@example.com").reason == "bounce"
        uid = db.scalar(select(User.id))
        assert email_service.emit(db, StreakMilestone(user_id=uid, days=3, streak_start=date(2026, 1, 1), xp_total=1)).status == "suppressed"
    late = event("email.delivered", "mock-1")  # an out-of-order event must not undo a bounce
    client.post("/email/webhooks/resend", content=late, headers=sign(late, msg_id="evt_late"))
    assert rows(session_factory)[0].status == "bounced"


def test_soft_bounce_does_not_suppress_and_complaint_does(email_on, client, session_factory):
    _accepted(session_factory, client)
    soft = event("email.bounced", "mock-1", bounce={"type": "Transient"})
    assert client.post("/email/webhooks/resend", content=soft, headers=sign(soft, msg_id="e1")).json()["status"] == "soft_bounce"
    with session_factory() as db:
        assert db.get(EmailSuppression, "alice@example.com") is None
    spam = event("email.complained", "mock-1")
    assert client.post("/email/webhooks/resend", content=spam, headers=sign(spam, msg_id="e2")).json()["status"] == "complained"
    with session_factory() as db:
        uid = db.scalar(select(User.id))
        assert db.get(EmailSuppression, "alice@example.com").reason == "complaint"
        assert email_service.emit(db, StreakMilestone(user_id=uid, days=7, streak_start=date(2026, 1, 1), xp_total=1)).status == "suppressed"


# ================================================================== admin
def test_admin_email_routes_reject_anonymous_and_learners(email_on, client):
    paths = [("get", "/admin/email/overview"), ("get", "/admin/email/deliveries"), ("get", "/admin/email/templates/welcome/preview"),
             ("post", f"/admin/email/deliveries/{uuid.uuid4()}/retry")]
    for method, path in paths:
        assert getattr(client, method)(path).status_code == 401, path
    as_learner(client, "bob-token")
    for method, path in paths:
        assert getattr(client, method)(path).status_code == 403, path


def test_admin_overview_shows_real_counts_and_never_a_secret(email_on, client, session_factory):
    login(client, "bob-token")
    login(client, "alice-token")
    with session_factory() as db:
        email_service.deliver(db, db.scalar(select(EmailDelivery).order_by(EmailDelivery.created_at)).id, email_on, MockProvider())
    as_admin(client, session_factory, "alice-token", "google-sub-alice")
    data = client.get("/admin/email/overview").json()
    assert data["totals"] == {"accepted": 1, "queued": 1} and data["total"] == 2
    assert data["provider"] == {"name": "resend", "configured": True, "sender": "LingoTrack <hello@mail.test>",
                                "webhook_secret_set": True, "confirms_delivery": True, "app_base_url": "https://app.test"}
    assert {t["name"]: t["active"] for t in data["templates"]} == {
        "welcome": True, "achievement_milestone": True, "course_completed": True, "streak_milestone": True, "inactivity_reminder": True}
    assert all(r["recipient"] in ("b***@example.com", "a***@example.com") for r in data["recent"])
    blob = json.dumps(data) + client.get("/admin/email/deliveries").text
    for secret in (API_KEY, WEBHOOK_SECRET, "alice@example.com", "bob@example.com"):
        assert secret not in blob


def test_admin_overview_with_email_disabled_reports_it_honestly(client, session_factory):
    as_admin(client, session_factory)
    data = client.get("/admin/email/overview").json()
    assert data["provider"]["configured"] is False and data["provider"]["name"] == "disabled"
    assert data["totals"] == {"skipped": 1}  # the admin's own registration was recorded as skipped: nothing was sent


def test_admin_deliveries_filter_and_paginate(email_on, client, session_factory):
    login(client, "bob-token")
    login(client, "alice-token")
    as_admin(client, session_factory)
    page = client.get("/admin/email/deliveries?limit=1").json()
    assert page["total"] == 2 and len(page["items"]) == 1
    assert client.get("/admin/email/deliveries?status=queued").json()["total"] == 2
    assert client.get("/admin/email/deliveries?status=accepted").json()["total"] == 0
    assert client.get("/admin/email/deliveries?status=bogus").status_code == 422
    assert client.get("/admin/email/deliveries?limit=1000").status_code == 422


def test_admin_retry_only_works_for_failed_sends_the_provider_never_accepted(email_on, client, session_factory):
    login(client, "alice-token")
    with session_factory() as db:
        row = db.scalar(select(EmailDelivery))
        email_service.deliver(db, row.id, email_on, MockProvider(fail_with=PermanentEmailError("rejected"), failures=-1))
        rid = str(row.id)
    as_admin(client, session_factory)
    retried = client.post(f"/admin/email/deliveries/{rid}/retry")
    assert retried.status_code == 200 and retried.json()["status"] == "queued" and retried.json()["attempts"] == 0
    assert client.post(f"/admin/email/deliveries/{rid}/retry").status_code == 409  # already queued: no second re-queue
    with session_factory() as db:
        email_service.deliver(db, uuid.UUID(rid), email_on, MockProvider())
    assert client.post(f"/admin/email/deliveries/{rid}/retry").status_code == 409  # accepted: a resend would duplicate it
    assert client.post(f"/admin/email/deliveries/{uuid.uuid4()}/retry").status_code == 404


def test_admin_preview_renders_every_template_with_sample_data_only(email_on, client, session_factory):
    as_admin(client, session_factory)
    for name in email_templates.SAMPLE_PAYLOADS:
        out = client.get(f"/admin/email/templates/{name}/preview").json()
        assert out["sample"] is True and "SAMPLE DATA" in out["html"] and "SAMPLE DATA" in out["text"]
        assert "alice@example.com" not in out["html"]
    assert client.get("/admin/email/templates/nope/preview").status_code == 404


# ================================================================== migration and CLI
def test_migration_0010_is_additive_and_previewable():
    import io
    from alembic import command
    from tests.test_migrations import _config

    buffer = io.StringIO()
    command.upgrade(_config(buffer), "0009:0010", sql=True)
    sql = buffer.getvalue()
    for table in ("email_deliveries", "email_preferences", "email_suppressions", "email_webhook_events"):
        assert f"CREATE TABLE {table} " in sql
    assert "uq_email_deliveries_idempotency_key" in sql and "ck_email_deliveries_status_valid" in sql
    assert not [line for line in sql.splitlines() if line.strip().startswith(("DROP", "DELETE", "TRUNCATE", "ALTER", "INSERT"))]
    down = io.StringIO()
    command.downgrade(_config(down), "0010:0009", sql=True)
    assert "DROP TABLE email_deliveries" in down.getvalue() and "DROP TABLE users" not in down.getvalue()


def test_cli_preview_writes_html_and_text_for_every_template(tmp_path):
    from app.cli_email import write_previews

    written = write_previews(tmp_path)
    assert {p.suffix for p in written} == {".html", ".txt"} and len(written) == 2 * len(email_templates.SAMPLE_PAYLOADS)
    assert all("SAMPLE DATA" in p.read_text(encoding="utf-8") for p in written)


def test_cli_send_test_refuses_without_confirmation_and_without_configuration(monkeypatch, capsys):
    from app.cli_email import main

    assert main(["send-test", "--to", "a@b.com", "--template", "welcome", "--yes-send-real-email"]) == 2  # not configured
    monkeypatch.setenv("EMAIL_PROVIDER", "resend")
    monkeypatch.setenv("RESEND_API_KEY", API_KEY)
    get_settings.cache_clear()
    sent = []
    monkeypatch.setattr(email_provider.ResendProvider, "send", lambda self, e: sent.append(e))
    assert main(["send-test", "--to", "a@b.com", "--template", "welcome"]) == 2  # no confirmation flag
    assert sent == []
