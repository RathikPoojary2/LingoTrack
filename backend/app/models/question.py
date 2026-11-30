import uuid

from sqlalchemy import (
    Boolean, CheckConstraint, ForeignKey, Index, Integer, String, Text, UniqueConstraint, Uuid, false, text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

QUESTION_TYPES = (
    "multiple_choice",
    "image_selection",
    "listening",
    "drag_drop",
    "sentence_ordering",
    "fill_blank",
    "matching",
)


class Question(Base):
    __tablename__ = "questions"
    __table_args__ = (
        UniqueConstraint("unit_id", "sort_order", name="uq_questions_unit_sort_order"),
        CheckConstraint(
            "type IN ('multiple_choice', 'image_selection', 'listening', 'drag_drop', "
            "'sentence_ordering', 'fill_blank', 'matching')",
            name="type_valid",
        ),
        CheckConstraint("difficulty BETWEEN 1 AND 3", name="difficulty_valid"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    unit_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("units.id", ondelete="CASCADE"), nullable=False)
    type: Mapped[str] = mapped_column(String(30), nullable=False)
    prompt: Mapped[str] = mapped_column(Text, nullable=False)
    hint: Mapped[str | None] = mapped_column(Text)
    prompt_image_ref: Mapped[str | None] = mapped_column(String(500))
    prompt_audio_ref: Mapped[str | None] = mapped_column(String(500))
    # Shown only after the learner submits an answer (Feature 05). Never in question payloads.
    explanation: Mapped[str | None] = mapped_column(Text)
    difficulty: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    is_challenge: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False)
    is_published: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    # Language of the interface-facing text (hint, explanation, answer tiles written in that language).
    text_language_code: Mapped[str] = mapped_column(
        String(10), ForeignKey("languages.code", ondelete="RESTRICT"), nullable=False, server_default="en"
    )

    options: Mapped[list["QuestionOption"]] = relationship(cascade="all, delete-orphan", passive_deletes=True)


class QuestionOption(Base):
    __tablename__ = "question_options"
    __table_args__ = (
        CheckConstraint("side IS NULL OR side IN ('left', 'right')", name="side_valid"),
        CheckConstraint("correct_position IS NULL OR correct_position >= 1", name="correct_position_valid"),
        Index("ix_question_options_question_id", "question_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    question_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("questions.id", ondelete="CASCADE"), nullable=False)
    text: Mapped[str] = mapped_column(String(500), nullable=False)
    image_ref: Mapped[str | None] = mapped_column(String(500))
    audio_ref: Mapped[str | None] = mapped_column(String(500))
    side: Mapped[str | None] = mapped_column(String(5))  # matching only: "left" / "right"
    # --- ANSWER DATA: never serialized to learners ---
    # (false(), not text("false"): this class has a column named `text` that shadows sqlalchemy.text.)
    is_correct: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())
    correct_position: Mapped[int | None] = mapped_column(Integer)
    match_key: Mapped[str | None] = mapped_column(String(100))


class QuestionVocabulary(Base):
    """Which vocabulary words a question exercises (many-to-many). Content metadata owned by the seed/admin.

    Drives vocabulary mastery and revision (Feature 07). Only practice questions are ever counted toward
    mastery. Rows cascade with the question or the word; learner history in question_answers is protected
    separately (RESTRICT on questions). The question and the word are expected to be in the same unit.
    """

    __tablename__ = "question_vocabulary"
    __table_args__ = (Index("ix_question_vocabulary_vocabulary_id", "vocabulary_id"),)

    question_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("questions.id", ondelete="CASCADE"), primary_key=True
    )
    vocabulary_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("vocabulary.id", ondelete="CASCADE"), primary_key=True
    )
