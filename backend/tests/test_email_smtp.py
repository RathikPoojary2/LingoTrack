"""SMTP (Gmail) email provider: configuration, TLS, authentication, failure mapping, retries, consent, admin.

MOCKED: smtplib.SMTP is replaced by FakeSMTP, so nothing here can open a network connection or send an email.
"""
import logging
import smtplib
import ssl
import uuid
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.core.config import Settings, get_settings
from app.models.email import EmailDelivery, EmailSuppression
from app.models.user import User
from app.services import email_provider, email_service, email_smtp
from app.services.email_events import AchievementEarned, StreakMilestone
from app.services.email_provider import OutgoingEmail, PermanentEmailError, RecipientRejectedError, TemporaryEmailError
from tests.admin_fixtures import as_admin, user_id
from tests.auth_fixtures import client, session_factory, verifier  # noqa: F401
from tests.content_fixtures import login, onboard
from tests.test_email import opt_in, rows

PASSWORD = "abcd efgh ijkl mnop-SECRET"
USERNAME = "sender.account@gmail.com"


class FakeSMTP:
    """Stands in for smtplib.SMTP. Class attributes set the behaviour of the next connections; `events` records the order."""

    events: list = []
    connect_error: Exception | None = None
    starttls_error: Exception | None = None
    login_error: Exception | None = None
    send_error: Exception | None = None
    send_errors_left = 0  # how many sends fail before one succeeds (used with send_error)
    sent_messages: list = []

    @classmethod
    def reset(cls):
        cls.events, cls.sent_messages = [], []
        cls.connect_error = cls.starttls_error = cls.login_error = cls.send_error = None
        cls.send_errors_left = 0

    def __init__(self, host, port, timeout=None):
        if FakeSMTP.connect_error is not None:
            raise FakeSMTP.connect_error
        FakeSMTP.events.append(("connect", host, port, timeout))

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        FakeSMTP.events.append(("close",))
        return False

    def ehlo(self):
        FakeSMTP.events.append(("ehlo",))

    def starttls(self, context=None):
        FakeSMTP.events.append(("starttls", context))
        if FakeSMTP.starttls_error is not None:
            raise FakeSMTP.starttls_error

    def login(self, user, password):
        FakeSMTP.events.append(("login", user, password))
        if FakeSMTP.login_error is not None:
            raise FakeSMTP.login_error

    def send_message(self, message):
        FakeSMTP.events.append(("send", message))
        if FakeSMTP.send_error is not None and (FakeSMTP.send_errors_left != 0):
            FakeSMTP.send_errors_left -= 1
            raise FakeSMTP.send_error
        FakeSMTP.sent_messages.append(message)


@pytest.fixture(autouse=True)
def fake_smtp(monkeypatch):
    FakeSMTP.reset()
    monkeypatch.setattr(email_smtp.smtplib, "SMTP", FakeSMTP)
    return FakeSMTP


def kinds():
    return [e[0] for e in FakeSMTP.events]


def provider(**over) -> email_smtp.SmtpProvider:
    args = dict(host="smtp.gmail.com", port=587, username=USERNAME, password=PASSWORD, sender="LingoTrack <sender.account@gmail.com>")
    args.update(over)
    return email_smtp.SmtpProvider(**args)


def mail(**over) -> OutgoingEmail:
    base = dict(
        to="learner@example.com", subject="Welcome to LingoTrack, Alice!", html="<p>Hello <b>Alice</b></p>", text="Hello Alice",
        idempotency_key="lingotrack-1234", headers={"List-Unsubscribe": "<https://app.test/api/email/unsubscribe-one-click?t=x>",
                                                    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"},
    )
    base.update(over)
    return OutgoingEmail(**base)


def settings_for(**env) -> Settings:
    return Settings(**{"database_url": "postgresql://u:p@localhost/db", "google_client_id": "x", "jwt_secret": "s" * 40, **env})


@pytest.fixture
def smtp_on(monkeypatch):
    """The SMTP provider configured (against FakeSMTP). Request BEFORE `client`."""
    for key, value in {
        "EMAIL_PROVIDER": "smtp", "SMTP_USERNAME": USERNAME, "SMTP_PASSWORD": PASSWORD, "SMTP_HOST": "smtp.gmail.com",
        "SMTP_PORT": "587", "EMAIL_FROM": f"LingoTrack <{USERNAME}>", "APP_BASE_URL": "https://app.test", "EMAIL_DISPATCH": "none",
    }.items():
        monkeypatch.setenv(key, value)
    get_settings.cache_clear()
    return get_settings()


# ================================================================== configuration
def test_defaults_keep_email_off_and_gmail_settings_are_standard():
    s = settings_for()
    assert s.email_provider == "disabled" and s.smtp_host == "smtp.gmail.com" and s.smtp_port == 587
    assert s.smtp_username is None and s.smtp_timeout_seconds == 20
    assert s.smtp_password is None or not s.smtp_password.get_secret_value()  # no credentials unless someone sets them


def test_smtp_provider_can_be_selected_but_unknown_ones_cannot():
    assert settings_for(email_provider="smtp").email_provider == "smtp"
    with pytest.raises(ValueError):
        settings_for(email_provider="sendgrid")


@pytest.mark.parametrize("bad", [{"smtp_port": 465}, {"smtp_port": 0}, {"smtp_port": 70000}, {"smtp_host": "smtp.gmail.com; evil"},
                                 {"smtp_host": "https://smtp.gmail.com"}, {"smtp_host": ""}, {"smtp_username": "a b@gmail.com"},
                                 {"smtp_username": "a@gmail.com\r\nBcc: x@y.z"}, {"smtp_timeout_seconds": 1}, {"smtp_timeout_seconds": 500}])
def test_unsafe_smtp_settings_are_rejected(bad):
    with pytest.raises(ValueError):
        settings_for(**bad)


def test_smtp_host_is_normalised_and_other_starttls_ports_are_allowed():
    s = settings_for(smtp_host=" SMTP.Gmail.COM ", smtp_port=2525)
    assert s.smtp_host == "smtp.gmail.com" and s.smtp_port == 2525


def test_the_password_is_a_secret_and_never_appears_in_settings_or_provider_text():
    s = settings_for(email_provider="smtp", smtp_username=USERNAME, smtp_password=PASSWORD)
    assert PASSWORD not in repr(s) and PASSWORD not in str(s.model_dump())
    built = email_provider.build_provider(s)
    assert isinstance(built, email_smtp.SmtpProvider)
    assert PASSWORD not in repr(built) and USERNAME not in repr(built)


@pytest.mark.parametrize("env", [{}, {"smtp_username": USERNAME}, {"smtp_password": PASSWORD}, {"smtp_username": " ", "smtp_password": PASSWORD}])
def test_smtp_without_both_credentials_behaves_like_disabled(env):
    assert email_provider.build_provider(settings_for(email_provider="smtp", **env)) is None


def test_other_providers_are_unaffected():
    assert email_provider.build_provider(settings_for()) is None
    assert email_provider.build_provider(settings_for(email_provider="resend")) is None
    assert isinstance(email_provider.build_provider(settings_for(email_provider="resend", resend_api_key="k")), email_provider.ResendProvider)
    assert email_provider.CONFIRMS_DELIVERY == {"resend": True, "smtp": False}


# ================================================================== TLS and authentication
def test_it_connects_upgrades_to_tls_and_only_then_authenticates():
    result = provider().send(mail())
    assert kinds() == ["connect", "ehlo", "starttls", "ehlo", "login", "send", "close"]
    assert FakeSMTP.events[0][1:] == ("smtp.gmail.com", 587, 20.0)
    assert result.provider == "smtp"


def test_the_tls_context_verifies_the_certificate_and_host_name():
    provider().send(mail())
    context = next(e[1] for e in FakeSMTP.events if e[0] == "starttls")
    assert isinstance(context, ssl.SSLContext)
    assert context.verify_mode == ssl.CERT_REQUIRED and context.check_hostname is True


def test_credentials_are_never_sent_before_tls_is_established():
    provider().send(mail())
    assert kinds().index("starttls") < kinds().index("login")
    FakeSMTP.reset()
    FakeSMTP.starttls_error = smtplib.SMTPNotSupportedError("STARTTLS extension not supported by server.")
    with pytest.raises(PermanentEmailError, match="STARTTLS"):
        provider().send(mail())
    assert "login" not in kinds() and "send" not in kinds()  # no TLS: the password and the message stay on this machine


def test_an_untrusted_certificate_stops_everything_without_retrying():
    FakeSMTP.starttls_error = ssl.SSLCertVerificationError("certificate verify failed: self-signed certificate")
    with pytest.raises(PermanentEmailError, match="certificate could not be verified"):
        provider().send(mail())
    assert "login" not in kinds() and "send" not in kinds()


def test_the_login_uses_the_configured_username_and_app_password():
    provider().send(mail())
    assert ("login", USERNAME, PASSWORD) in FakeSMTP.events


def test_a_wrong_app_password_is_permanent_and_leaks_nothing():
    FakeSMTP.login_error = smtplib.SMTPAuthenticationError(535, f"5.7.8 Username and Password not accepted for {USERNAME} / {PASSWORD}".encode())
    with pytest.raises(PermanentEmailError) as caught:
        provider().send(mail())
    text = str(caught.value)
    assert "authentication failed" in text and "535" in text
    assert PASSWORD not in text and USERNAME not in text and caught.value.__cause__ is None
    assert "send" not in kinds()


def test_a_temporary_authentication_problem_is_retryable():
    FakeSMTP.login_error = smtplib.SMTPAuthenticationError(454, b"4.7.0 Temporary authentication failure")
    with pytest.raises(TemporaryEmailError):
        provider().send(mail())


# ================================================================== the message
def test_the_message_is_multipart_with_text_and_html_and_the_expected_headers():
    result = provider().send(mail(subject="Hello"))
    (message,) = FakeSMTP.sent_messages
    assert message.get_content_type() == "multipart/alternative"
    types = [part.get_content_type() for part in message.iter_parts()]
    assert types == ["text/plain", "text/html"]
    assert message["From"] == "LingoTrack <sender.account@gmail.com>" and message["To"] == "learner@example.com"
    assert message["Subject"] == "Hello" and message["Date"]
    assert "unsubscribe-one-click" in message["List-Unsubscribe"] and message["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    assert message.get_body(("plain",)).get_content().strip() == "Hello Alice"
    assert "<b>Alice</b>" in message.get_body(("html",)).get_content()
    assert result.message_id == message["Message-ID"].strip("<>") and len(result.message_id) <= 100


def test_the_message_id_is_derived_from_the_delivery_and_ends_with_the_senders_domain():
    first = provider().send(mail(idempotency_key="lingotrack-abc"))
    assert "lingotrack-abc" in first.message_id and first.message_id.endswith("@gmail.com")
    assert provider().send(mail(idempotency_key="lingotrack-xyz")).message_id != first.message_id


def test_reply_to_is_added_only_when_configured():
    provider(reply_to="support@example.com").send(mail())
    provider().send(mail())
    with_reply, without = FakeSMTP.sent_messages
    assert with_reply["Reply-To"] == "support@example.com" and without["Reply-To"] is None


@pytest.mark.parametrize("field", ["subject", "to"])
def test_header_injection_is_rejected_before_any_connection(field):
    with pytest.raises(PermanentEmailError, match="invalid header"):
        provider().send(mail(**{field: "x\r\nBcc: attacker@example.com"}))
    assert FakeSMTP.events == []


# ================================================================== failures, honestly classified
def raises(exc, expected, **kw):
    FakeSMTP.reset()
    FakeSMTP.send_error, FakeSMTP.send_errors_left = exc, -1
    with pytest.raises(expected) as caught:
        provider().send(mail(**kw))
    return caught.value


@pytest.mark.parametrize("code", [421, 450, 451, 452])
def test_4xx_responses_are_temporary(code):
    raises(smtplib.SMTPDataError(code, b"4.x.x try again later"), TemporaryEmailError)


@pytest.mark.parametrize("code", [550, 552, 553, 554])
def test_5xx_responses_are_permanent(code):
    raises(smtplib.SMTPDataError(code, b"5.x.x rejected"), PermanentEmailError)


def test_gmail_quota_errors_are_temporary_even_though_they_are_5xx():
    raises(smtplib.SMTPDataError(550, b"5.4.5 Daily user sending quota exceeded."), TemporaryEmailError)
    raises(smtplib.SMTPDataError(552, b"4.7.0 too many messages, rate limit"), TemporaryEmailError)


def test_a_refused_sender_is_permanent():
    raises(smtplib.SMTPSenderRefused(553, b"5.1.8 sender address rejected", "x@y.z"), PermanentEmailError)


def test_a_permanently_refused_recipient_is_a_recipient_rejection():
    err = raises(smtplib.SMTPRecipientsRefused({"learner@example.com": (550, b"5.1.1 user unknown")}), RecipientRejectedError)
    assert isinstance(err, PermanentEmailError) and "550" in str(err)


def test_a_temporarily_refused_recipient_is_retryable():
    raises(smtplib.SMTPRecipientsRefused({"learner@example.com": (451, b"4.2.1 mailbox busy")}), TemporaryEmailError)


@pytest.mark.parametrize("exc", [TimeoutError("timed out"), smtplib.SMTPServerDisconnected("connection unexpectedly closed"),
                                 ConnectionResetError("reset"), OSError("network unreachable")])
def test_network_problems_are_temporary(exc):
    raises(exc, TemporaryEmailError)


def test_a_failure_after_the_message_was_handed_over_warns_that_a_retry_may_duplicate_it():
    err = raises(smtplib.SMTPServerDisconnected("closed during DATA"), TemporaryEmailError)
    assert "may already have accepted" in str(err) and "twice" in str(err)


def test_connection_failures_before_sending_do_not_carry_the_duplicate_warning():
    FakeSMTP.reset()
    FakeSMTP.connect_error = ConnectionRefusedError("refused")
    with pytest.raises(TemporaryEmailError) as caught:
        provider().send(mail())
    assert "twice" not in str(caught.value)


def test_no_failure_message_ever_contains_the_password_or_the_username():
    for exc in (smtplib.SMTPDataError(550, f"echo {PASSWORD} {USERNAME}".encode()), smtplib.SMTPDataError(451, f"echo {PASSWORD}".encode()),
                smtplib.SMTPAuthenticationError(535, PASSWORD.encode())):
        FakeSMTP.reset()
        (FakeSMTP.login_error, FakeSMTP.send_error) = (exc, None) if isinstance(exc, smtplib.SMTPAuthenticationError) else (None, exc)
        FakeSMTP.send_errors_left = -1
        with pytest.raises((TemporaryEmailError, PermanentEmailError)) as caught:
            provider().send(mail())
        assert PASSWORD not in str(caught.value) and USERNAME not in str(caught.value)


def test_nothing_is_logged_by_the_provider(caplog):
    with caplog.at_level(logging.DEBUG):
        provider().send(mail())
        raises(smtplib.SMTPDataError(550, b"nope"), PermanentEmailError)
    assert PASSWORD not in caplog.text and USERNAME not in caplog.text and "Alice" not in caplog.text


# ================================================================== through the outbox (retries, idempotency, consent)
def _welcome(factory):
    with factory() as db:
        return db.scalar(select(EmailDelivery).where(EmailDelivery.template == "welcome")).id


def test_accepted_by_smtp_is_recorded_as_accepted_and_never_as_delivered(smtp_on, client, session_factory):
    login(client, "alice-token")
    with session_factory() as db:
        assert email_service.deliver(db, _welcome(session_factory), smtp_on) == "accepted"
        row = db.scalar(select(EmailDelivery))
        assert row.status == "accepted" and row.provider == "smtp" and row.provider_message_id and row.delivered_at is None
    assert len(FakeSMTP.sent_messages) == 1 and FakeSMTP.sent_messages[0]["To"] == "alice@example.com"


def test_a_row_is_sent_once_even_if_two_workers_race(smtp_on, client, session_factory):
    login(client, "alice-token")
    did = _welcome(session_factory)
    with session_factory() as db:
        assert email_service.deliver(db, did, smtp_on) == "accepted"
        assert email_service.deliver(db, did, smtp_on) == "not_claimed"
    assert len(FakeSMTP.sent_messages) == 1


def test_temporary_smtp_failures_use_the_existing_backoff_then_succeed(smtp_on, client, session_factory):
    login(client, "alice-token")
    did = _welcome(session_factory)
    FakeSMTP.send_error, FakeSMTP.send_errors_left = smtplib.SMTPDataError(451, b"4.3.0 try later"), 2
    now = datetime.now(timezone.utc)
    with session_factory() as db:
        assert email_service.deliver(db, did, smtp_on, now=now) == "retrying"
        row = db.get(EmailDelivery, did)
        first_wait = row.next_attempt_at.replace(tzinfo=timezone.utc) - now
        assert email_service.deliver(db, did, smtp_on, now=now + timedelta(seconds=10)) == "not_claimed"  # not due yet
        later = now + timedelta(minutes=2)
        assert email_service.deliver(db, did, smtp_on, now=later) == "retrying"
        second_wait = db.get(EmailDelivery, did).next_attempt_at.replace(tzinfo=timezone.utc) - later
        assert second_wait > first_wait  # exponential backoff
        assert email_service.deliver(db, did, smtp_on, now=now + timedelta(hours=1)) == "accepted"
        assert db.get(EmailDelivery, did).attempts == 3
    assert len(FakeSMTP.sent_messages) == 1


def test_attempts_are_capped_for_smtp_too(smtp_on, client, session_factory):
    login(client, "alice-token")
    did = _welcome(session_factory)
    FakeSMTP.send_error, FakeSMTP.send_errors_left = smtplib.SMTPDataError(451, b"later"), -1
    now = datetime.now(timezone.utc)
    with session_factory() as db:
        results = [email_service.deliver(db, did, smtp_on, now=now + timedelta(days=i)) for i in range(smtp_on.email_max_attempts)]
        row = db.get(EmailDelivery, did)
    assert results[-1] == "failed" and results[:-1] == ["retrying"] * (smtp_on.email_max_attempts - 1)
    assert row.provider_message_id is None and "gave up" in row.last_error


def test_authentication_failure_is_permanent_at_the_outbox_level_and_the_password_is_not_stored(smtp_on, client, session_factory):
    login(client, "alice-token")
    did = _welcome(session_factory)
    FakeSMTP.login_error = smtplib.SMTPAuthenticationError(535, f"bad {PASSWORD}".encode())
    with session_factory() as db:
        assert email_service.deliver(db, did, smtp_on) == "failed"
        assert email_service.deliver(db, did, smtp_on) == "not_claimed"  # no retry loop against a wrong password
        row = db.get(EmailDelivery, did)
        assert row.attempts == 1 and "authentication failed" in row.last_error
        assert PASSWORD not in row.last_error and PASSWORD not in str(row.payload)
    assert FakeSMTP.sent_messages == []


def test_a_recipient_the_server_refuses_for_good_is_failed_and_suppressed(smtp_on, client, session_factory):
    login(client, "alice-token")
    did = _welcome(session_factory)
    FakeSMTP.send_error, FakeSMTP.send_errors_left = smtplib.SMTPRecipientsRefused({"alice@example.com": (550, b"5.1.1 unknown")}), -1
    with session_factory() as db:
        assert email_service.deliver(db, did, smtp_on) == "failed"
        assert db.get(EmailSuppression, "alice@example.com").reason == "bounce"
    uid = user_id(session_factory, "google-sub-alice")
    opt_in(session_factory)
    with session_factory() as db:
        assert email_service.emit(db, StreakMilestone(user_id=uid, days=3, streak_start=date(2026, 1, 1), xp_total=1)).status == "suppressed"


def test_the_same_event_still_queues_only_once_under_smtp(smtp_on, client, session_factory):
    login(client, "alice-token")
    uid = user_id(session_factory, "google-sub-alice")
    with session_factory() as db:
        first = email_service.emit(db, StreakMilestone(user_id=uid, days=3, streak_start=date(2026, 1, 1), xp_total=1))
        again = email_service.emit(db, StreakMilestone(user_id=uid, days=3, streak_start=date(2026, 1, 1), xp_total=1))
    assert first.id == again.id and len(rows(session_factory)) == 2  # the welcome plus one streak row


def test_existing_users_with_no_stored_choice_receive_learning_emails_over_smtp_but_not_after_unsubscribing(smtp_on, client, session_factory):
    login(client, "alice-token")  # a user with no stored choice
    uid = user_id(session_factory, "google-sub-alice")
    with session_factory() as db:
        row = email_service.emit(db, AchievementEarned(
            user_id=uid, code="c", name="First Steps", description="d", earned_count=1, total_count=3, xp_total=5))
        assert row.status == "queued"
        assert email_service.deliver(db, row.id, smtp_on) == "accepted"
        email_service.unsubscribe_all(db, uuid.UUID(str(uid)))
        later = email_service.emit(db, AchievementEarned(
            user_id=uid, code="d", name="Second", description="d", earned_count=2, total_count=3, xp_total=9))
        assert later.status == "suppressed"
    assert len(FakeSMTP.sent_messages) == 1  # nothing further goes to an unsubscribed user


def test_consenting_learners_get_the_one_click_unsubscribe_headers_over_smtp(smtp_on, client, session_factory):
    onboard(client, "alice-token", unlock_all=False)
    opt_in(session_factory)
    uid = user_id(session_factory, "google-sub-alice")
    with session_factory() as db:
        row = email_service.emit(db, StreakMilestone(user_id=uid, days=3, streak_start=date(2026, 1, 1), xp_total=1))
        assert email_service.deliver(db, row.id, smtp_on) == "accepted"
    (message,) = [m for m in FakeSMTP.sent_messages]
    assert "api/email/unsubscribe-one-click?t=" in message["List-Unsubscribe"]
    assert message["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    assert "Unsubscribe" in message.get_body(("html",)).get_content()


def test_nothing_connects_while_the_provider_is_disabled(client, session_factory):
    login(client, "alice-token")  # EMAIL_PROVIDER=disabled (the test default)
    assert FakeSMTP.events == [] and [r.status for r in rows(session_factory)] == ["skipped"]


def test_smtp_selected_without_credentials_is_treated_as_not_configured(smtp_on, client, session_factory, monkeypatch):
    login(client, "alice-token")  # queued while fully configured ...
    did = _welcome(session_factory)
    monkeypatch.setenv("SMTP_PASSWORD", "")  # ... then the password goes missing before it is sent
    get_settings.cache_clear()
    with session_factory() as db:
        assert email_service.deliver(db, did, get_settings()) == "skipped"
        assert "not configured" in db.get(EmailDelivery, did).last_error
    assert FakeSMTP.events == []


# ================================================================== admin screen and CLI
def test_the_admin_screen_reports_that_smtp_cannot_confirm_delivery_and_never_exposes_credentials(smtp_on, client, session_factory):
    login(client, "bob-token")
    as_admin(client, session_factory)
    data = client.get("/admin/email/overview").json()
    assert data["provider"]["name"] == "smtp" and data["provider"]["configured"] is True and data["provider"]["confirms_delivery"] is False
    blob = client.get("/admin/email/overview").text + client.get("/admin/email/deliveries").text
    assert PASSWORD not in blob and "alice@example.com" not in blob  # no password, no full recipient address
    assert "smtp_password" not in blob and "smtp_username" not in blob and '"password"' not in blob
    # The sender address is shown on purpose (it is not a secret); with Gmail it is the same address as the login.
    assert data["provider"]["sender"] == f"LingoTrack <{USERNAME}>"


def test_resend_still_reports_that_it_can_confirm_delivery(monkeypatch, client, session_factory):
    monkeypatch.setenv("EMAIL_PROVIDER", "resend")
    monkeypatch.setenv("RESEND_API_KEY", "re_key")
    get_settings.cache_clear()
    as_admin(client, session_factory)
    assert client.get("/admin/email/overview").json()["provider"]["confirms_delivery"] is True


def test_cli_send_test_with_smtp_needs_explicit_confirmation(smtp_on, capsys):
    from app.cli_email import main

    assert main(["send-test", "--to", "someone@example.com", "--template", "welcome"]) == 2  # no confirmation flag
    assert FakeSMTP.events == []
    assert main(["send-test", "--to", "someone@example.com", "--template", "welcome", "--yes-send-real-email"]) == 0
    welcome = FakeSMTP.sent_messages[0]  # the welcome email is sent as the real thing, with no SAMPLE label
    assert welcome["Subject"] == "Welcome to LingoTrack, there!" and "SAMPLE" not in welcome.get_body(("html",)).get_content()
    assert main(["send-test", "--to", "someone@example.com", "--template", "welcome", "--name", "Asha Rao", "--yes-send-real-email"]) == 0
    assert FakeSMTP.sent_messages[1]["Subject"] == "Welcome to LingoTrack, Asha!"
    assert main(["send-test", "--to", "someone@example.com", "--template", "streak_milestone", "--yes-send-real-email"]) == 0
    assert FakeSMTP.sent_messages[2]["Subject"].startswith("[SAMPLE]")  # invented numbers stay labelled
    assert PASSWORD not in capsys.readouterr().out


def test_smtp_messages_carry_the_mascot_inline_instead_of_a_hosted_image(smtp_on, client, session_factory):
    login(client, "alice-token")
    with session_factory() as db:
        assert email_service.deliver(db, _welcome(session_factory), smtp_on) == "accepted"
    (message,) = FakeSMTP.sent_messages
    html = message.get_body(("html",)).get_content()
    assert "cid:lumo-mascot@lingotrack.app" in html and "/email/lumo.png" not in html
    images = [part for part in message.walk() if part.get_content_type() == "image/png"]
    assert len(images) == 1 and images[0]["Content-ID"] == "<lumo-mascot@lingotrack.app>" and images[0].get_filename() == "lumo.png" and images[0].get_content()[:4] == b"\x89PNG"
    assert message.get_body(("plain",)) is not None  # the text part is untouched
