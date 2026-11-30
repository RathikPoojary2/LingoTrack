"""Vocabulary mastery (mvp §16, §17), derived on read from the learner's stored answers. Nothing here writes.

A word's status comes only from the learner's PRACTICE / REVISION answers (question_answers.submission_id is
set) to published, non-challenge questions linked to that word through question_vocabulary. Challenge answers
are never counted: their per-question outcome is hidden after a failed attempt, so letting it move a word's
status would leak it.
"""
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.course import Course, Section, Unit
from app.models.progress import QuestionAnswer, UserVocabulary
from app.models.question import Question, QuestionVocabulary
from app.models.user import User
from app.models.vocabulary import Vocabulary

NEEDS_REVIEW, LEARNING, MASTERED = "needs_review", "learning", "mastered"
STATUSES = (NEEDS_REVIEW, LEARNING, MASTERED)

# The only tuning knobs. Approved rules (feature-07-spec.md section 5):
WINDOW = 5                 # the most recent counted answers per word that are looked at
NEEDS_REVIEW_WRONG = 2     # this many wrong in the window => needs review (the newest being wrong also does)
MASTERED_MIN_ANSWERS = 3   # at least this many counted answers ...
MASTERED_STREAK = 3        # ... the latest this many all correct ...
MASTERED_MAX_WRONG = 1     # ... and at most this many wrong in the window


def classify(recent_correct: list[bool]) -> str:
    """Status from the latest counted answers, NEWEST FIRST (at most WINDOW of them are used)."""
    recent = recent_correct[:WINDOW]
    wrong = sum(1 for ok in recent if not ok)
    if recent and (not recent[0] or wrong >= NEEDS_REVIEW_WRONG):
        return NEEDS_REVIEW
    if len(recent) >= MASTERED_MIN_ANSWERS and all(recent[:MASTERED_STREAK]) and wrong <= MASTERED_MAX_WRONG:
        return MASTERED
    return LEARNING


def as_utc(value: datetime | None) -> datetime | None:
    """SQLite hands back naive datetimes; they are UTC wall-clock values."""
    if value is None:
        return None
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


@dataclass(frozen=True)
class WordState:
    word_id: uuid.UUID
    status: str
    last_reviewed_at: datetime | None  # newest counted answer, None if there is none
    wrong_in_window: int
    newest_correct: bool | None


def encountered_word_ids(db: Session, user: User) -> list[uuid.UUID]:
    """Words the learner has met, in published content of their learning language (same scope as GET /vocabulary)."""
    return list(db.scalars(
        select(Vocabulary.id)
        .join(UserVocabulary, UserVocabulary.vocabulary_id == Vocabulary.id)
        .join(Unit, Vocabulary.unit_id == Unit.id)
        .join(Section, Unit.section_id == Section.id)
        .join(Course, Section.course_id == Course.id)
        .where(
            UserVocabulary.user_id == user.id,
            Unit.is_published, Section.is_published, Course.is_published,
            Course.language_code == user.learning_settings.learning_language_code,
        )
    ))


def word_states(db: Session, user: User) -> dict[uuid.UUID, WordState]:
    """Status of every encountered, visible word. Words with no counted answer yet are 'learning'."""
    ids = encountered_word_ids(db, user)
    if not ids:
        return {}
    ranked = (
        select(
            QuestionVocabulary.vocabulary_id.label("vid"),
            QuestionAnswer.is_correct.label("ok"),
            QuestionAnswer.created_at.label("at"),
            func.row_number().over(
                partition_by=QuestionVocabulary.vocabulary_id,
                # created_at ties (coarse clocks) fall back to the later attempt of the same question, then to a stable id
                order_by=(QuestionAnswer.created_at.desc(), QuestionAnswer.attempt_number.desc(), QuestionAnswer.id.desc()),
            ).label("rn"),
        )
        .join(QuestionAnswer, QuestionAnswer.question_id == QuestionVocabulary.question_id)
        .join(Question, Question.id == QuestionVocabulary.question_id)
        .where(
            QuestionAnswer.user_id == user.id,
            QuestionAnswer.submission_id.is_not(None),  # practice/revision rows only, never challenge answers
            Question.is_published,
            Question.is_challenge.is_(False),
            QuestionVocabulary.vocabulary_id.in_(ids),
        )
        .subquery()
    )
    recent: dict[uuid.UUID, list[tuple[bool, datetime]]] = {}
    for vid, ok, at in db.execute(select(ranked.c.vid, ranked.c.ok, ranked.c.at).where(ranked.c.rn <= WINDOW).order_by(ranked.c.vid, ranked.c.rn)):
        recent.setdefault(vid, []).append((bool(ok), at))

    states: dict[uuid.UUID, WordState] = {}
    for word_id in ids:
        rows = recent.get(word_id, [])
        flags = [ok for ok, _ in rows]
        states[word_id] = WordState(
            word_id=word_id,
            status=classify(flags),
            last_reviewed_at=as_utc(rows[0][1]) if rows else None,
            wrong_in_window=sum(1 for ok in flags if not ok),
            newest_correct=flags[0] if flags else None,
        )
    return states
