"""Persistent Speaking Journal entries and asynchronous four-agent review state."""
import uuid
from datetime import datetime

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    Uuid,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

JOURNAL_MODES = ("free", "quest")
JOURNAL_STATUSES = ("pending", "processing", "completed", "failed")


def _in(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


class SpeakingJournalEntry(Base):
    __tablename__ = "speaking_journal_entries"
    __table_args__ = (
        CheckConstraint(_in("mode", JOURNAL_MODES), name="mode_valid"),
        CheckConstraint(_in("status", JOURNAL_STATUSES), name="status_valid"),
        UniqueConstraint("user_id", "client_session_id", name="user_client_session"),
        Index("ix_speaking_journal_entries_user_finished", "user_id", "finished_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    client_session_id: Mapped[str] = mapped_column(String(80), nullable=False)
    language_code: Mapped[str] = mapped_column(String(12), nullable=False)
    language_name: Mapped[str] = mapped_column(String(80), nullable=False)
    level: Mapped[str] = mapped_column(String(4), nullable=False)
    scenario: Mapped[str] = mapped_column(String(40), nullable=False)
    mode: Mapped[str] = mapped_column(String(16), nullable=False)
    character_id: Mapped[str | None] = mapped_column(String(41))
    quest_id: Mapped[str | None] = mapped_column(String(41))
    duration_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default=text("0"))
    learner_turns: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default=text("0"))
    turns: Mapped[list[dict]] = mapped_column(JSON, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending", server_default="pending")
    agent_states: Mapped[dict | None] = mapped_column(JSON)
    feedback: Mapped[dict | None] = mapped_column(JSON)
    error_message: Mapped[str | None] = mapped_column(String(300))
    finished_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
