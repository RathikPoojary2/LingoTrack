"""The email agent's own scheduler: runs inside the API process, so a deployed backend needs no cron job or Task Scheduler.

What it does, only when EMAIL_SCHEDULER=true AND a real email provider is configured:
  * every EMAIL_SCHEDULER_INTERVAL_SECONDS it sends everything that is queued or due for retry (the same as `python -m app.cli_email run`);
  * once a day, from EMAIL_SCHEDULER_INACTIVITY_HOUR_UTC onwards, it queues inactivity reminders (the same as `inactivity --apply`).

Why it is safe to run in more than one process or after a restart: sending claims each row atomically (`run_due`), and the inactivity
step never queues a second reminder inside EMAIL_INACTIVITY_MIN_GAP_DAYS, so a repeat run the same day queues nothing new. Learners who
switched reminders off or unsubscribed are skipped exactly as with the command line.

It is OFF by default, so a development server pointed at a real database never emails real learners by accident. A failed step is logged
(its type only, never an address or a message body) and the loop carries on.
"""
import asyncio
import logging
from collections.abc import Callable
from contextlib import suppress
from datetime import date, datetime, timezone

from sqlalchemy.orm import Session

from app.core.config import Settings
from app.services import email_service, email_triggers
from app.services.email_provider import EmailProvider, build_provider

logger = logging.getLogger(__name__)


class EmailScheduler:
    def __init__(
        self,
        settings: Settings,
        session_factory: Callable[[], Session],
        provider: EmailProvider | None,
        clock: Callable[[], datetime] = email_service.utcnow,
    ):
        self.settings = settings
        self._sessions = session_factory
        self._provider = provider
        self._clock = clock
        self._inactivity_done_on: date | None = None
        self._task: asyncio.Task | None = None

    # ---------------------------------------------------------------- one pass (synchronous, so it can be tested without waiting)
    def tick(self) -> dict:
        """One pass: queue today's inactivity reminders when it is time, then send whatever is due. Returns what happened."""
        now = self._clock().astimezone(timezone.utc)
        result: dict = {"queued": None, "sent": None}
        if self._inactivity_done_on != now.date() and now.hour >= self.settings.email_scheduler_inactivity_hour_utc:
            try:
                stats: dict = {}
                with self._sessions() as db:
                    email_triggers.schedule_inactivity_reminders(db, self.settings, now=now, apply=True, stats=stats)
                result["queued"] = stats.get("qualifying", 0)
                self._inactivity_done_on = now.date()  # only after it worked: a failure is tried again on the next pass
            except Exception as exc:  # noqa: BLE001
                logger.error("email scheduler: queueing inactivity reminders failed (%s)", type(exc).__name__)
        try:
            with self._sessions() as db:
                result["sent"] = email_service.run_due(db, self.settings, self._provider, now=now)
        except Exception as exc:  # noqa: BLE001
            logger.error("email scheduler: sending due emails failed (%s)", type(exc).__name__)
        if result["queued"] or any((result["sent"] or {}).get(k) for k in ("accepted", "retrying", "failed", "skipped")):
            logger.info("email scheduler: queued %s inactivity reminder(s), delivery results %s", result["queued"] or 0, result["sent"])
        return result

    # ---------------------------------------------------------------- the background loop
    async def _loop(self) -> None:
        while True:
            await asyncio.to_thread(self.tick)  # database and SMTP calls block, so they run off the event loop
            await asyncio.sleep(self.settings.email_scheduler_interval_seconds)

    def start(self) -> None:
        if self._task is None:
            self._task = asyncio.get_running_loop().create_task(self._loop(), name="email-scheduler")
            logger.info(
                "email scheduler started: sends due emails every %ss and queues inactivity reminders daily from %02d:00 UTC",
                self.settings.email_scheduler_interval_seconds, self.settings.email_scheduler_inactivity_hour_utc,
            )

    async def stop(self) -> None:
        task, self._task = self._task, None
        if task is not None:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task
            logger.info("email scheduler stopped")


def build_scheduler(settings: Settings, session_factory: Callable[[], Session]) -> EmailScheduler | None:
    """The scheduler to run, or None when it is switched off or email is not configured (nothing would be sent anyway)."""
    if not settings.email_scheduler:
        return None
    provider = build_provider(settings)
    if provider is None:
        logger.warning("EMAIL_SCHEDULER is on but EMAIL_PROVIDER is not configured, so the email scheduler is not started")
        return None
    return EmailScheduler(settings, session_factory, provider)
