"""The in-process email scheduler: off by default, started and stopped with the app, queues inactivity reminders once a day and sends what is due.

MOCKED: SQLite and a MockProvider that only records. Nothing here can reach a real mail server, and no test sends to a real address.
"""
import asyncio
import logging
from datetime import datetime, timedelta, timezone

import pytest

from app.core.config import Settings
from app.models.email import EmailDelivery
from app.services import email_scheduler as scheduler_module
from app.services import email_service
from app.services.email_provider import MockProvider
from app.services.email_scheduler import EmailScheduler, build_scheduler
from tests.auth_fixtures import client, session_factory, verifier  # noqa: F401
from tests.content_fixtures import onboard
from tests.test_email import _make_inactive, email_on, opt_in, rows  # noqa: F401  (shared fixtures and helpers)


def fixed_clock(hour=10):
    """Today's real date (the learner's activity days are relative to it) at a fixed hour of the day."""
    state = {"now": datetime.now(timezone.utc).replace(hour=hour, minute=0, second=0, microsecond=0)}

    def clock():
        return state["now"]

    clock.state = state
    return clock


def learner(client, session_factory, email_on, **opt):
    """A signed-in learner whose queued welcome email has already been sent (to a throwaway mock), so only the reminder is left to observe."""
    onboard(client, "alice-token", unlock_all=False)
    opt_in(session_factory, **opt)
    with session_factory() as db:
        email_service.run_due(db, email_on, MockProvider())


def make(email_on, session_factory, clock=None, provider=None, **overrides):
    settings = email_on.model_copy(update={"email_scheduler": True, **overrides})
    provider = provider or MockProvider()
    return EmailScheduler(settings, session_factory, provider, clock or fixed_clock()), provider


# ------------------------------------------------------------------ switched off by default
def test_the_scheduler_is_off_by_default_and_needs_a_configured_provider(email_on, session_factory):
    assert Settings(database_url="postgresql://u:p@localhost/db", google_client_id="x", jwt_secret="s" * 40).email_scheduler is False
    assert build_scheduler(email_on, session_factory) is None  # EMAIL_SCHEDULER not set: nothing runs, nothing is emailed
    on = email_on.model_copy(update={"email_scheduler": True, "email_provider": "disabled"})
    assert build_scheduler(on, session_factory) is None  # on, but no provider: would send nothing anyway
    configured = build_scheduler(email_on.model_copy(update={"email_scheduler": True}), session_factory)
    assert isinstance(configured, EmailScheduler)


@pytest.mark.parametrize("name, value", [
    ("email_scheduler_interval_seconds", 29), ("email_scheduler_interval_seconds", 3601),
    ("email_scheduler_inactivity_hour_utc", -1), ("email_scheduler_inactivity_hour_utc", 24),
])
def test_the_scheduler_settings_are_range_checked(name, value):
    with pytest.raises(ValueError):
        Settings(database_url="postgresql://u:p@localhost/db", google_client_id="x", jwt_secret="s" * 40, **{name: value})


# ------------------------------------------------------------------ one pass
def test_a_pass_queues_the_reminder_and_sends_it(email_on, client, session_factory, monkeypatch):
    learner(client, session_factory, email_on)
    _make_inactive(monkeypatch, 5)
    sched, provider = make(email_on, session_factory)
    result = sched.tick()
    assert result["queued"] == 1 and result["sent"].get("accepted") == 1
    assert len(provider.sent) == 1 and "learning.inactive" in [r.event_type for r in rows(session_factory)]


def test_it_does_not_queue_before_the_configured_hour_but_still_sends_what_is_due(email_on, client, session_factory, monkeypatch):
    learner(client, session_factory, email_on)
    _make_inactive(monkeypatch, 5)
    clock = fixed_clock(hour=6)
    sched, provider = make(email_on, session_factory, clock)
    assert sched.tick()["queued"] is None and provider.sent == []  # 06:00 is before 09:00 UTC
    clock.state["now"] = clock.state["now"].replace(hour=9)
    assert sched.tick()["queued"] == 1


def test_inactivity_is_queued_once_a_day_not_on_every_pass(email_on, client, session_factory, monkeypatch):
    learner(client, session_factory, email_on)
    _make_inactive(monkeypatch, 5)
    calls = []
    real = scheduler_module.email_triggers.schedule_inactivity_reminders
    monkeypatch.setattr(scheduler_module.email_triggers, "schedule_inactivity_reminders", lambda *a, **k: calls.append(1) or real(*a, **k))
    clock = fixed_clock()
    sched, provider = make(email_on, session_factory, clock)
    sched.tick(); sched.tick(); sched.tick()
    assert len(calls) == 1 and len(provider.sent) == 1  # three passes the same day: one scan, one email
    clock.state["now"] += timedelta(days=1)
    sched.tick()
    assert len(calls) == 2 and len(provider.sent) == 1  # next day it scans again, but the 14-day gap means nothing new is sent


def test_a_restart_does_not_send_a_second_reminder(email_on, client, session_factory, monkeypatch):
    learner(client, session_factory, email_on)
    _make_inactive(monkeypatch, 5)
    first, provider = make(email_on, session_factory)
    first.tick()
    restarted, provider_two = make(email_on, session_factory)  # a new process has no memory of today's run
    restarted.tick()
    assert len(provider.sent) == 1 and provider_two.sent == []
    assert len([r for r in rows(session_factory) if r.event_type == "learning.inactive"]) == 1


def test_learners_who_switched_reminders_off_get_nothing(email_on, client, session_factory, monkeypatch):
    learner(client, session_factory, email_on, reminders=False)
    _make_inactive(monkeypatch, 5)
    sched, provider = make(email_on, session_factory)
    assert sched.tick()["queued"] == 0 and provider.sent == []


def test_learners_who_are_active_or_gone_for_too_long_get_nothing(email_on, client, session_factory, monkeypatch):
    learner(client, session_factory, email_on)
    for days_ago in (1, 61):
        _make_inactive(monkeypatch, days_ago)
        sched, provider = make(email_on, session_factory)
        assert sched.tick()["queued"] == 0 and provider.sent == []


def test_a_temporary_send_failure_is_retried_on_a_later_pass(email_on, client, session_factory, monkeypatch):
    from app.services.email_provider import TemporaryEmailError

    learner(client, session_factory, email_on)
    _make_inactive(monkeypatch, 5)
    clock = fixed_clock()
    provider = MockProvider(fail_with=TemporaryEmailError("busy"), failures=1)
    sched, _ = make(email_on, session_factory, clock, provider)
    assert sched.tick()["sent"].get("retrying") == 1 and provider.sent == []
    clock.state["now"] += timedelta(hours=1)  # past the first back-off
    assert sched.tick()["sent"].get("accepted") == 1 and len(provider.sent) == 1


# ------------------------------------------------------------------ failures never stop it or leak
def test_a_failing_step_is_logged_without_details_and_the_next_pass_tries_again(email_on, client, session_factory, monkeypatch, caplog):
    learner(client, session_factory, email_on)
    _make_inactive(monkeypatch, 5)
    boom = {"on": True}
    real = scheduler_module.email_triggers.schedule_inactivity_reminders

    def flaky(*a, **k):
        if boom["on"]:
            raise RuntimeError("database says secret-address@example.com is broken")
        return real(*a, **k)

    monkeypatch.setattr(scheduler_module.email_triggers, "schedule_inactivity_reminders", flaky)
    sched, provider = make(email_on, session_factory)
    with caplog.at_level(logging.DEBUG):
        result = sched.tick()
    assert result["queued"] is None and "RuntimeError" in caplog.text and "secret-address" not in caplog.text
    boom["on"] = False
    assert sched.tick()["queued"] == 1 and len(provider.sent) == 1  # not marked done, so it is tried again


def test_a_failing_send_pass_is_survived(email_on, session_factory, monkeypatch, caplog):
    monkeypatch.setattr(scheduler_module.email_service, "run_due", lambda *a, **k: (_ for _ in ()).throw(ConnectionError("db down")))
    sched, _ = make(email_on, session_factory)
    with caplog.at_level(logging.DEBUG):
        assert sched.tick()["sent"] is None
    assert "ConnectionError" in caplog.text


# ------------------------------------------------------------------ the background loop and the app lifespan
def test_the_loop_runs_repeatedly_and_stops_cleanly(email_on, session_factory):
    async def scenario():
        sched, _ = make(email_on, session_factory, email_scheduler_interval_seconds=30)
        passes = []
        sched.tick = lambda: passes.append(1) or {}  # type: ignore[method-assign]
        sched.settings = sched.settings.model_copy(update={"email_scheduler_interval_seconds": 30})
        real_sleep = asyncio.sleep

        async def quick_sleep(_seconds):
            await real_sleep(0.01)

        scheduler_module.asyncio.sleep = quick_sleep  # type: ignore[assignment]
        try:
            sched.start()
            sched.start()  # a second start does not create a second loop
            await real_sleep(0.1)
            await sched.stop()
        finally:
            scheduler_module.asyncio.sleep = real_sleep  # type: ignore[assignment]
        count = len(passes)
        await real_sleep(0.05)
        return count, len(passes), sched._task

    count, after_stop, task = asyncio.run(scenario())
    assert count >= 2 and after_stop == count and task is None  # ran repeatedly, then really stopped


def test_the_app_starts_and_stops_the_scheduler_only_when_it_is_on(email_on, monkeypatch):
    from fastapi.testclient import TestClient

    from app.main import create_app

    started = []

    class Spy:
        def start(self):
            started.append("start")

        async def stop(self):
            started.append("stop")

    monkeypatch.setattr("app.main.build_scheduler", lambda settings, factory: None)
    with TestClient(create_app()):
        pass
    assert started == []  # off: nothing started
    monkeypatch.setattr("app.main.build_scheduler", lambda settings, factory: Spy())
    with TestClient(create_app()):
        assert started == ["start"]
    assert started == ["start", "stop"]


def test_nothing_in_a_default_test_environment_emails_anyone(email_on, session_factory):
    assert email_on.email_scheduler is False
    assert not rows(session_factory)
    assert isinstance(EmailDelivery.__tablename__, str)
