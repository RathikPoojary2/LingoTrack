"""Email automation engine: record an event once, decide whether it may be sent, deliver with retries, track what is known.

Design (small on purpose, no queue server):
  * emit()    records a typed event as a row in the outbox table `email_deliveries`. The unique idempotency key means the
              same real-world event can never queue twice, however often the code path runs. It never raises into the caller's
              request: callers use email_triggers.emit_safely().
  * deliver() claims one row atomically (queued/retrying -> sending), renders, sends, and records the outcome. A row is
              "accepted" only after the provider returned a message id; "delivered", "bounced" and "complained" come only
              from provider webhooks.
  * dispatch  right after the request commits, a small thread pool calls deliver() so registration never waits for email.
              A crash, restart or provider outage just leaves the row queued or retrying; `python -m app.cli_email run`
              (cron / Task Scheduler) sends everything that is due.
"""
import logging
import re
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, or_, select, text, update
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.db.upsert import insert_ignore
from app.models.email import (
    CATEGORY_ACHIEVEMENT, CATEGORY_REMINDER, CATEGORY_TRANSACTIONAL, EmailDelivery, EmailPreference, EmailSuppression,
    EmailWebhookEvent,
)
from app.models.user import STATUS_ACTIVE, User
from app.services import email_templates
from app.services.email_events import Event
from app.services.email_provider import (
    DailyQuotaExceededError, EmailProvider, OutgoingEmail, PermanentEmailError, RecipientRejectedError,
    TemporaryEmailError, build_provider,
)
from app.services.email_tokens import unsubscribe_page_url, unsubscribe_post_url

logger = logging.getLogger(__name__)

RETRY_DELAYS_S = (60, 300, 1800, 7200)  # wait before attempt 2, 3, 4, 5 ...
STALE_SENDING = timedelta(minutes=10)    # a "sending" row this old belongs to a crashed worker
_ADDRESS = re.compile(r"^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]{2,}$")
NONESSENTIAL = (CATEGORY_ACHIEVEMENT, CATEGORY_REMINDER)
_GMAIL_QUOTA_LOCK_KEY = 7420819
_gmail_quota_lock = threading.Lock()

_executor: ThreadPoolExecutor | None = None


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _utc_day_bounds(now: datetime) -> tuple[datetime, datetime]:
    utc_now = now.astimezone(timezone.utc) if now.tzinfo else now.replace(tzinfo=timezone.utc)
    start = utc_now.replace(hour=0, minute=0, second=0, microsecond=0)
    return start, start + timedelta(days=1)


def gmail_daily_used(db: Session, now: datetime | None = None, *, exclude_id: uuid.UUID | None = None) -> int:
    """Count persistent Gmail API sends accepted today plus active in-flight reservations."""
    now = now or utcnow()
    day_start, day_end = _utc_day_bounds(now)
    stale_before = now - STALE_SENDING
    in_flight = (EmailDelivery.status == "sending") & (EmailDelivery.updated_at >= stale_before)
    if exclude_id is not None:
        in_flight = in_flight & (EmailDelivery.id != exclude_id)
    return int(
        db.scalar(
            select(func.count())
            .select_from(EmailDelivery)
            .where(
                EmailDelivery.provider == "gmail_api",
                or_(
                    (EmailDelivery.accepted_at >= day_start) & (EmailDelivery.accepted_at < day_end),
                    in_flight,
                ),
            )
        )
        or 0
    )


def _aware(value: datetime | None) -> datetime | None:
    return value if value is None or value.tzinfo else value.replace(tzinfo=timezone.utc)


def normalise_address(email: str) -> str:
    return email.strip().lower()


# ---------------------------------------------------------------- preferences and suppression
def preferences_for(db: Session, user_id: uuid.UUID) -> EmailPreference | None:
    return db.get(EmailPreference, user_id)


def has_consent(db: Session, user: User, category: str) -> bool:
    """Learning emails are ON for everyone by default (product decision): a missing preference row means yes. The only ways
    to stop them are the master "Notifications" switch, switching a kind off in Settings, or an unsubscribe link, because
    every email must keep a working unsubscribe. Transactional email is not governed by this."""
    if category == CATEGORY_TRANSACTIONAL:
        return True
    if user.learning_settings is not None and not user.learning_settings.notifications_enabled:
        return False
    pref = preferences_for(db, user.id)
    if pref is None:
        return True
    if pref.unsubscribed_at is not None:
        return False
    return bool(pref.achievements if category == CATEGORY_ACHIEVEMENT else pref.reminders)


def opted_out(db: Session, user: User, category: str) -> bool:
    return not has_consent(db, user, category)


def suppression_reason(db: Session, address: str, category: str) -> str | None:
    row = db.get(EmailSuppression, normalise_address(address))
    if row is None:
        return None
    if category == CATEGORY_TRANSACTIONAL and row.reason != "bounce":
        return None  # a spam complaint stops marketing-style mail; a welcome to a deliverable address is still fine
    return f"address suppressed after a {row.reason}"


def set_preferences(db: Session, user: User, achievements: bool | None, reminders: bool | None) -> EmailPreference:
    pref = preferences_for(db, user.id)
    if pref is None:
        pref = EmailPreference(user_id=user.id, achievements=True, reminders=True)  # the default is on; the caller then changes one
        db.add(pref)
    if achievements is not None:
        pref.achievements = achievements
    if reminders is not None:
        pref.reminders = reminders
    if (achievements or reminders) and pref.unsubscribed_at is not None:
        pref.unsubscribed_at = None  # turning something back on is an explicit re-subscribe
    db.commit()
    return pref


def unsubscribe_all(db: Session, user_id: uuid.UUID) -> bool:
    """Stop all nonessential email for this user. Idempotent. False when the user does not exist."""
    if db.get(User, user_id) is None:
        return False
    pref = preferences_for(db, user_id)
    if pref is None:
        pref = EmailPreference(user_id=user_id, achievements=False, reminders=False)
        db.add(pref)
    if pref.unsubscribed_at is None:
        pref.unsubscribed_at = utcnow()
    db.commit()
    return True


# ---------------------------------------------------------------- recording an event
def _sent_recently(db: Session, user_id: uuid.UUID, now: datetime) -> int:
    return db.scalar(
        select(func.count()).select_from(EmailDelivery).where(
            EmailDelivery.user_id == user_id, EmailDelivery.category.in_(NONESSENTIAL),
            EmailDelivery.status.in_(("queued", "sending", "retrying", "accepted", "delivered")),
            EmailDelivery.created_at >= now - timedelta(hours=24),
        )
    ) or 0


def emit(db: Session, event: Event, settings: Settings | None = None, now: datetime | None = None) -> EmailDelivery | None:
    """Record an event (once) and, if it may be sent, queue it. Returns the row, or None if the user does not exist."""
    settings = settings or get_settings()
    now = now or utcnow()
    user = db.get(User, event.user_id)
    if user is None or user.status != STATUS_ACTIVE:
        return None
    address = normalise_address(user.email)
    reason: str | None = None
    status = "queued"
    if not _ADDRESS.match(address):
        status, reason = "failed", "invalid recipient address"
    elif build_provider(settings) is None:
        status, reason = "skipped", "email delivery is not configured (EMAIL_PROVIDER)"
    elif event.template in settings.disabled_templates:
        status, reason = "skipped", "this template is switched off"
    elif (why := suppression_reason(db, address, event.category)) is not None:
        status, reason = "suppressed", why
    elif not has_consent(db, user, event.category):
        status, reason = "suppressed", "recipient has switched off or unsubscribed from this kind of email"
    elif event.category in NONESSENTIAL and _sent_recently(db, user.id, now) >= settings.email_max_nonessential_per_day:
        status, reason = "skipped", "daily limit of learning emails reached"

    payload = {**event.payload(), "recipient_name": user.name}
    row_id = uuid.uuid4()
    inserted = insert_ignore(db, EmailDelivery, [{
        "id": row_id, "idempotency_key": event.idempotency_key(), "user_id": user.id, "recipient_email": address,
        "event_type": event.event_type, "template": event.template, "category": event.category, "payload": payload,
        "status": status, "attempts": 0, "next_attempt_at": now if status == "queued" else None,
        "last_error": reason, "created_at": now, "updated_at": now,
    }], ["idempotency_key"])
    db.commit()
    row = db.scalar(select(EmailDelivery).where(EmailDelivery.idempotency_key == event.idempotency_key()))
    if inserted and row is not None and row.status == "queued" and settings.email_dispatch == "thread":
        dispatch_async(row.id)
    return row


# ---------------------------------------------------------------- delivering
def _outgoing(row: EmailDelivery, user: User | None, settings: Settings) -> tuple[OutgoingEmail, email_templates.Rendered]:
    nonessential = row.category in NONESSENTIAL
    page = post = None
    if nonessential and row.user_id is not None:
        page, post = unsubscribe_page_url(row.user_id, settings), unsubscribe_post_url(row.user_id, settings)
    inline = settings.email_provider in ("smtp", "gmail_api")  # inline MIME images work even when APP_BASE_URL is localhost
    rendered = email_templates.render(row.template, row.payload, settings, unsubscribe_url=page, inline_lumo=inline)
    headers = {"List-Unsubscribe": f"<{post}>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"} if post else {}
    return OutgoingEmail(
        to=row.recipient_email, subject=rendered.subject, html=rendered.html, text=rendered.text,
        idempotency_key=f"lingotrack-{row.id}", headers=headers, tags={"event": row.event_type.replace(".", "_"), "template": row.template},
        inline_images={email_templates.LUMO_CID: email_templates.lumo_bytes()} if inline else {},
    ), rendered


def _claim(db: Session, delivery_id: uuid.UUID, now: datetime) -> bool:
    """Atomically move queued/retrying -> sending. Only one worker can win, so one row is never sent twice at once."""
    result = db.execute(
        update(EmailDelivery)
        .where(
            EmailDelivery.id == delivery_id, EmailDelivery.status.in_(("queued", "retrying")),
            (EmailDelivery.next_attempt_at.is_(None)) | (EmailDelivery.next_attempt_at <= now),
        )
        .values(status="sending", attempts=EmailDelivery.attempts + 1, updated_at=now)
        .execution_options(synchronize_session=False)
    )
    db.commit()
    return (result.rowcount or 0) == 1


def _short(message: str) -> str:
    return re.sub(r"\s+", " ", message)[:400]


def _reserve_gmail_slot(db: Session, row: EmailDelivery, limit: int, now: datetime) -> bool:
    """Atomically reserve one Gmail daily quota slot across threads and PostgreSQL worker processes."""
    with _gmail_quota_lock:
        if db.get_bind().dialect.name == "postgresql":
            db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": _GMAIL_QUOTA_LOCK_KEY})
        used = gmail_daily_used(db, now, exclude_id=row.id)
        if used >= limit:
            day_end = _utc_day_bounds(now)[1]
            row.attempts = max(0, row.attempts - 1)
            row.provider = None
            row.status = "retrying"
            row.next_attempt_at = day_end
            row.last_error = f"Gmail daily sending limit reached ({limit}/day); deferred until next UTC day"
            row.updated_at = now
            db.commit()
            return False
        row.provider = "gmail_api"
        row.updated_at = now
        db.commit()
        return True


def deliver(
    db: Session, delivery_id: uuid.UUID, settings: Settings | None = None, provider: EmailProvider | None = None,
    now: datetime | None = None,
) -> str:
    """Try to send one outbox row. Returns the resulting status (or "not_claimed" if another worker has it)."""
    settings = settings or get_settings()
    now = now or utcnow()
    provider = provider if provider is not None else build_provider(settings)
    if not _claim(db, delivery_id, now):
        return "not_claimed"
    row = db.get(EmailDelivery, delivery_id)
    db.refresh(row)  # the claim was a bulk UPDATE: reload what it wrote
    user = db.get(User, row.user_id) if row.user_id else None

    def finish(status: str, error: str | None = None, retry_in: int | None = None, retry_at: datetime | None = None) -> str:
        row.status, row.last_error, row.updated_at = status, error and _short(error), now
        if retry_at is not None:
            row.next_attempt_at = retry_at
        else:
            row.next_attempt_at = now + timedelta(seconds=retry_in) if retry_in is not None else None
        db.commit()
        return status

    if provider is None:
        return finish("skipped", "email delivery is not configured (EMAIL_PROVIDER)")
    if row.template in settings.disabled_templates:
        return finish("skipped", "this template is switched off")
    # Conditions may have changed since the event was queued (unsubscribed, bounced, account disabled).
    if user is not None and user.status != STATUS_ACTIVE:
        return finish("suppressed", "the account is no longer active")
    reason = suppression_reason(db, row.recipient_email, row.category)
    if reason is None and user is not None and not has_consent(db, user, row.category):
        reason = "recipient has switched off or unsubscribed from this kind of email"
    if reason is not None:
        return finish("suppressed", reason)
    try:
        email, rendered = _outgoing(row, user, settings)
    except Exception:  # noqa: BLE001 - a template bug is permanent for this row; never retry-loop on it
        logger.exception("Email template %s failed to render for delivery %s", row.template, row.id)
        return finish("failed", "the email could not be rendered")
    row.subject = rendered.subject
    if provider.name == "gmail_api" and not _reserve_gmail_slot(db, row, settings.gmail_daily_limit, now):
        return "retrying"
    try:
        result = provider.send(email)
    except DailyQuotaExceededError as exc:
        row.attempts = max(0, row.attempts - 1)
        row.provider = None
        return finish("retrying", str(exc), retry_at=_utc_day_bounds(now)[1])
    except TemporaryEmailError as exc:
        row.provider = None
        if row.attempts >= settings.email_max_attempts:
            return finish("failed", f"gave up after {row.attempts} attempts: {exc}")
        delay = RETRY_DELAYS_S[min(row.attempts - 1, len(RETRY_DELAYS_S) - 1)]
        if exc.retry_after:
            delay = max(delay, exc.retry_after)
        return finish("retrying", str(exc), retry_in=delay)
    except RecipientRejectedError as exc:
        row.provider = None
        insert_ignore(db, EmailSuppression, [{"email": row.recipient_email, "reason": "bounce"}], ["email"])
        return finish("failed", str(exc))
    except PermanentEmailError as exc:
        row.provider = None
        return finish("failed", str(exc))
    row.provider, row.provider_message_id, row.accepted_at = result.provider, result.message_id, now
    return finish("accepted")


def run_due(db: Session, settings: Settings | None = None, provider: EmailProvider | None = None, limit: int = 100,
            now: datetime | None = None) -> dict[str, int]:
    """The worker: recover crashed sends, then deliver everything that is due. Safe to run from several processes."""
    settings = settings or get_settings()
    now = now or utcnow()
    stale = db.execute(
        update(EmailDelivery).where(EmailDelivery.status == "sending", EmailDelivery.updated_at < now - STALE_SENDING)
        .values(status="retrying", next_attempt_at=now, last_error="recovered after an interrupted send")
        .execution_options(synchronize_session=False)
    )
    db.commit()
    ids = list(db.scalars(
        select(EmailDelivery.id).where(EmailDelivery.status.in_(("queued", "retrying")), EmailDelivery.next_attempt_at <= now)
        .order_by(EmailDelivery.next_attempt_at).limit(limit)
    ))
    counts: dict[str, int] = {"recovered": stale.rowcount or 0}
    for delivery_id in ids:
        outcome = deliver(db, delivery_id, settings, provider, now)
        counts[outcome] = counts.get(outcome, 0) + 1
    return counts


def retry_failed(db: Session, delivery_id: uuid.UUID, now: datetime | None = None) -> EmailDelivery | None:
    """Admin resend. Only a row the provider never accepted may be retried, so a retry can never duplicate a sent email."""
    now = now or utcnow()
    result = db.execute(
        update(EmailDelivery).where(EmailDelivery.id == delivery_id, EmailDelivery.status == "failed",
                                    EmailDelivery.provider_message_id.is_(None))
        .values(status="queued", attempts=0, next_attempt_at=now, last_error=None, updated_at=now)
        .execution_options(synchronize_session=False)
    )
    db.commit()
    if (result.rowcount or 0) != 1:
        return None
    row = db.get(EmailDelivery, delivery_id)
    db.refresh(row)
    return row


# ---------------------------------------------------------------- non-blocking dispatch
def _dispatch(delivery_id: uuid.UUID) -> None:
    from app.db.session import get_sessionmaker

    try:
        with get_sessionmaker()() as db:
            deliver(db, delivery_id)
    except Exception:  # noqa: BLE001 - the row stays queued/retrying; the worker will pick it up
        logger.exception("Background email dispatch failed for %s", delivery_id)


def dispatch_async(delivery_id: uuid.UUID) -> None:
    global _executor
    if _executor is None:
        _executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="email-dispatch")
    _executor.submit(_dispatch, delivery_id)


# ---------------------------------------------------------------- provider webhooks (delivered / bounced / complained)
def apply_provider_event(db: Session, event_id: str, event_type: str, message_id: str | None, bounce_kind: str | None = None,
                         now: datetime | None = None) -> str:
    """Update a delivery from a verified provider event. Replays are ignored; late events never downgrade a final state."""
    now = now or utcnow()
    if not insert_ignore(db, EmailWebhookEvent, [{"id": event_id[:120]}], ["id"]):
        db.rollback()
        return "duplicate"
    row = db.scalar(select(EmailDelivery).where(EmailDelivery.provider_message_id == message_id)) if message_id else None
    action = "ignored"
    if row is not None:
        if event_type == "email.delivered" and row.status in ("accepted", "retrying", "sending"):
            row.status, row.delivered_at, row.updated_at, action = "delivered", now, now, "delivered"
        elif event_type == "email.bounced":
            if (bounce_kind or "").lower() == "transient":
                row.last_error, row.updated_at, action = "temporary bounce reported by the provider", now, "soft_bounce"
            else:
                row.status, row.last_error, row.updated_at, action = "bounced", "the address bounced permanently", now, "bounced"
                insert_ignore(db, EmailSuppression, [{"email": row.recipient_email, "reason": "bounce"}], ["email"])
        elif event_type == "email.complained":
            row.status, row.last_error, row.updated_at, action = "complained", "the recipient reported this email as spam", now, "complained"
            insert_ignore(db, EmailSuppression, [{"email": row.recipient_email, "reason": "complaint"}], ["email"])
    db.commit()
    return action


def totals_by_status(db: Session) -> dict[str, int]:
    return {status: count for status, count in db.execute(select(EmailDelivery.status, func.count()).group_by(EmailDelivery.status))}
