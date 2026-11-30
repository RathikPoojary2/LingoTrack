"""Email automation data: an outbox of deliveries (also the idempotency record), preferences, suppressions, webhook dedupe."""
import uuid
from datetime import datetime

from sqlalchemy import JSON, Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text, Uuid, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

# Status is only ever what is actually known:
#   queued     recorded, not yet handed to the provider
#   sending    claimed by a worker right now
#   retrying   a send failed temporarily; will be tried again at next_attempt_at
#   accepted   the provider accepted the message (this is NOT proof of inbox delivery)
#   delivered  the provider reported delivery (webhook)
#   bounced / complained   reported by the provider (webhook)
#   failed     permanent failure or attempts exhausted
#   suppressed the recipient is suppressed or opted out, so nothing was sent
#   skipped    nothing was sent because email is disabled or the template is switched off
STATUSES = ("queued", "sending", "retrying", "accepted", "delivered", "bounced", "complained", "failed", "suppressed", "skipped")
CATEGORY_TRANSACTIONAL, CATEGORY_ACHIEVEMENT, CATEGORY_REMINDER = "transactional", "achievement", "reminder"
CATEGORIES = (CATEGORY_TRANSACTIONAL, CATEGORY_ACHIEVEMENT, CATEGORY_REMINDER)


def _in(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


class EmailDelivery(Base):
    __tablename__ = "email_deliveries"
    __table_args__ = (
        CheckConstraint(_in("status", STATUSES), name="status_valid"),
        CheckConstraint(_in("category", CATEGORIES), name="category_valid"),
        Index("ix_email_deliveries_status_next", "status", "next_attempt_at"),
        Index("ix_email_deliveries_user_event", "user_id", "event_type"),
        Index("ix_email_deliveries_created_at", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # A stable key per real-world event (for example "user.registered:<user id>"): the same event can never queue twice.
    idempotency_key: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    user_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    recipient_email: Mapped[str] = mapped_column(String(320), nullable=False)
    event_type: Mapped[str] = mapped_column(String(60), nullable=False)
    template: Mapped[str] = mapped_column(String(60), nullable=False)
    category: Mapped[str] = mapped_column(String(20), nullable=False)
    payload: Mapped[dict] = mapped_column(JSON, nullable=False)  # template data only: never a secret or a token
    subject: Mapped[str | None] = mapped_column(String(300))
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="queued", server_default="queued")
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default=text("0"))
    next_attempt_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    provider: Mapped[str | None] = mapped_column(String(30))
    provider_message_id: Mapped[str | None] = mapped_column(String(100), index=True)
    last_error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class EmailPreference(Base):
    """Opt-outs for the NONESSENTIAL emails only. Transactional emails (welcome) are never governed by these."""

    __tablename__ = "email_preferences"

    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    achievements: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default=text("true"))
    reminders: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default=text("true"))
    unsubscribed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # "stop all nonessential email"
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class EmailSuppression(Base):
    """An address the provider told us is bad. Nonessential mail is never sent to it; transactional mail is skipped too
    after a hard bounce (the address does not exist) but not after a complaint-free soft event."""

    __tablename__ = "email_suppressions"
    __table_args__ = (CheckConstraint("reason IN ('bounce', 'complaint')", name="reason_valid"),)

    email: Mapped[str] = mapped_column(String(320), primary_key=True)  # stored lower-case
    reason: Mapped[str] = mapped_column(String(20), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class EmailWebhookEvent(Base):
    """Provider webhook ids already processed, so a replayed or retried webhook changes nothing twice."""

    __tablename__ = "email_webhook_events"

    id: Mapped[str] = mapped_column(String(120), primary_key=True)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
