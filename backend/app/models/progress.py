"""Learner progress, answers and vocabulary history (Feature 05)."""
import uuid
from datetime import datetime

from sqlalchemy import (
    JSON, Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint, Uuid, false, func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

# JSONB on PostgreSQL, plain JSON elsewhere (the in-memory SQLite used by tests).
JSONType = JSON().with_variant(JSONB(), "postgresql")


class UnitProgress(Base):
    """One row per learner and unit; a row exists once the unit has been started."""

    __tablename__ = "unit_progress"
    __table_args__ = (
        CheckConstraint("passed_at IS NULL OR completed_at IS NOT NULL", name="passed_requires_completed"),
        CheckConstraint("attempts_count >= 0", name="attempts_count_valid"),
        CheckConstraint("checkpoint_version >= 0", name="checkpoint_version_valid"),
        CheckConstraint("(last_correct IS NULL) = (last_total IS NULL)", name="last_score_complete"),
        CheckConstraint(
            "last_correct IS NULL OR (last_total >= 1 AND last_correct >= 0 AND last_correct <= last_total)",
            name="last_score_valid",
        ),
        Index("ix_unit_progress_unit_id", "unit_id"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    unit_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("units.id", ondelete="RESTRICT"), primary_key=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The completion requirement is met (challenge passed, or an unscored unit finished). Never cleared.
    passed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    attempts_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))
    last_correct: Mapped[int | None] = mapped_column(Integer)
    last_total: Mapped[int | None] = mapped_column(Integer)
    last_attempt_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    lesson_checkpoint: Mapped[dict | None] = mapped_column(JSONType)
    checkpoint_version: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))
    checkpoint_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class ChallengeAttempt(Base):
    __tablename__ = "challenge_attempts"
    __table_args__ = (
        UniqueConstraint("user_id", "attempt_id", name="uq_challenge_attempts_user_id_attempt_id"),
        UniqueConstraint("user_id", "unit_id", "attempt_number", name="uq_challenge_attempts_user_unit_attempt_number"),
        CheckConstraint("attempt_number >= 1", name="attempt_number_valid"),
        CheckConstraint("total_count >= 1 AND correct_count >= 0 AND correct_count <= total_count", name="counts_valid"),
        CheckConstraint("pass_threshold_percent BETWEEN 1 AND 100", name="threshold_valid"),
        # The stored pass flag must agree with the integer rule, so the database itself rejects a wrong value.
        CheckConstraint(
            "passed = (correct_count * 100 >= pass_threshold_percent * total_count)", name="passed_matches_rule"
        ),
        CheckConstraint("xp_awarded >= 0 AND (xp_awarded = 0 OR passed)", name="xp_only_on_pass"),
        # XP for the first successful challenge of a unit can be awarded only once.
        Index(
            "uq_challenge_attempts_one_xp_award", "user_id", "unit_id", unique=True,
            postgresql_where=text("xp_awarded > 0"), sqlite_where=text("xp_awarded > 0"),
        ),
        # (user_id, unit_id) lookups are served by uq_challenge_attempts_user_unit_attempt_number.
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    unit_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("units.id", ondelete="RESTRICT"), nullable=False)
    attempt_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)  # client-generated idempotency key
    attempt_number: Mapped[int] = mapped_column(Integer, nullable=False)
    correct_count: Mapped[int] = mapped_column(Integer, nullable=False)
    total_count: Mapped[int] = mapped_column(Integer, nullable=False)
    passed: Mapped[bool] = mapped_column(Boolean, nullable=False)
    pass_threshold_percent: Mapped[int] = mapped_column(Integer, nullable=False)  # snapshot at submission time
    xp_awarded: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class QuestionAnswer(Base):
    """A submitted answer. Used for practice answers (submission_id) and challenge answers (challenge_attempt_id)."""

    __tablename__ = "question_answers"
    __table_args__ = (
        UniqueConstraint("user_id", "submission_id", name="uq_question_answers_user_id_submission_id"),
        UniqueConstraint("user_id", "question_id", "attempt_number", name="uq_question_answers_user_question_attempt_number"),
        CheckConstraint("attempt_number >= 1", name="attempt_number_valid"),
        CheckConstraint("(submission_id IS NULL) <> (challenge_attempt_id IS NULL)", name="exactly_one_source"),
        CheckConstraint("xp_awarded >= 0 AND (xp_awarded = 0 OR is_correct)", name="xp_only_when_correct"),
        # XP for the first correct answer to a question can be awarded only once.
        Index(
            "uq_question_answers_one_xp_award", "user_id", "question_id", unique=True,
            postgresql_where=text("xp_awarded > 0"), sqlite_where=text("xp_awarded > 0"),
        ),
        # (user_id, question_id) lookups are served by uq_question_answers_user_question_attempt_number.
        Index("ix_question_answers_challenge_attempt_id", "challenge_attempt_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    question_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("questions.id", ondelete="RESTRICT"), nullable=False)
    submission_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    challenge_attempt_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("challenge_attempts.id", ondelete="CASCADE")
    )
    attempt_number: Mapped[int] = mapped_column(Integer, nullable=False)  # nth answer by this user to this question
    answer: Mapped[dict] = mapped_column(JSONType, nullable=False)  # canonical submitted answer (option ids only)
    # --- internal evaluation result: never serialized to learners except as "result" for the submitted question ---
    is_correct: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())
    xp_awarded: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class UserVocabulary(Base):
    """A vocabulary word the learner has encountered (by starting its unit)."""

    __tablename__ = "user_vocabulary"

    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    vocabulary_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("vocabulary.id", ondelete="RESTRICT"), primary_key=True
    )
    first_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
