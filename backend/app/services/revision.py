"""Revision (mvp §16): which words to revisit and which practice questions to ask. Read-only.

Learners answer the returned questions with the existing POST /questions/{id}/answer; because status and
priority are derived from stored answers, they update after every answer.

A word is "due" when its status is needs_review or learning (mastered words are not due). A due word is only
"revisable" if at least one published, non-challenge question in an unlocked and started unit is linked to it; the due counts and the
word list only include revisable words, so a revision never promises a word it cannot ask about.
"""
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.models.course import Unit
from app.models.progress import QuestionAnswer
from app.models.question import Question, QuestionVocabulary
from app.models.user import User
from app.models.vocabulary import Vocabulary
from app.schemas.dashboard import RevisionBlock
from app.schemas.revision import RevisionOut, RevisionSummary, RevisionWord
from app.services import content, mastery
from app.services import progress as progress_service

COOLDOWN = timedelta(minutes=10)  # a word just answered correctly sinks to the end of the queue
DEFAULT_LIMIT = 10
MAX_LIMIT = 20
_STATUS_RANK = {mastery.NEEDS_REVIEW: 0, mastery.LEARNING: 1}


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _open_unit_ids(db: Session, user: User, states: dict | None) -> set[uuid.UUID]:
    """Unlocked and started units: the only ones whose questions POST /questions/{id}/answer accepts."""
    states = states if states is not None else progress_service.unit_states(db, user)
    return progress_service.open_unit_ids(states)


def _due(states: dict[uuid.UUID, mastery.WordState]) -> list[mastery.WordState]:
    return [s for s in states.values() if s.status in _STATUS_RANK]


def _revisable_word_ids(db: Session, word_ids: list[uuid.UUID], unit_ids: set[uuid.UUID]) -> set[uuid.UUID]:
    if not word_ids or not unit_ids:
        return set()
    return set(db.scalars(
        select(QuestionVocabulary.vocabulary_id)
        .join(Question, Question.id == QuestionVocabulary.question_id)
        .where(
            QuestionVocabulary.vocabulary_id.in_(word_ids),
            Question.is_published, Question.is_challenge.is_(False), Question.unit_id.in_(unit_ids),
        )
        .distinct()
    ))


def revision_block(db: Session, user: User, states: dict | None = None) -> RevisionBlock:
    """Counts for the dashboard (mvp §8E)."""
    word_states = mastery.word_states(db, user)
    due = _due(word_states)
    revisable = _revisable_word_ids(db, [s.word_id for s in due], _open_unit_ids(db, user, states))
    return RevisionBlock(
        due_count=len(revisable),
        needs_review_count=sum(1 for s in due if s.word_id in revisable and s.status == mastery.NEEDS_REVIEW),
    )


def _rank_key(state: mastery.WordState, word: Vocabulary, now: datetime):
    cooling = state.newest_correct is True and state.last_reviewed_at is not None and now - state.last_reviewed_at < COOLDOWN
    return (
        cooling,                                   # just answered correctly: later
        _STATUS_RANK[state.status],                # needs_review before learning
        -state.wrong_in_window,                    # more recent mistakes first
        state.last_reviewed_at is None,            # something reviewed before never-reviewed
        state.last_reviewed_at or datetime.min.replace(tzinfo=timezone.utc),  # the longest-ago first
        word.word.lower(), word.word, str(word.id),
    )


def get_revision(db: Session, user: User, limit: int = DEFAULT_LIMIT, now: datetime | None = None) -> RevisionOut:
    now = (now or utc_now()).astimezone(timezone.utc)
    limit = max(1, min(limit, MAX_LIMIT))
    word_states = mastery.word_states(db, user)
    summary = {s: 0 for s in mastery.STATUSES}
    for state in word_states.values():
        summary[state.status] += 1

    due = _due(word_states)
    unit_ids = _open_unit_ids(db, user, None)
    due_ids = [s.word_id for s in due]

    candidates: dict[uuid.UUID, list[Question]] = {}
    if due_ids and unit_ids:
        rows = db.execute(
            select(QuestionVocabulary.vocabulary_id, Question)
            .join(Question, Question.id == QuestionVocabulary.question_id)
            .where(
                QuestionVocabulary.vocabulary_id.in_(due_ids),
                Question.is_published, Question.is_challenge.is_(False), Question.unit_id.in_(unit_ids),
            )
            .options(selectinload(Question.options))
        )
        for word_id, question in rows:
            candidates.setdefault(word_id, []).append(question)

    revisable = [s for s in due if s.word_id in candidates]
    words = {w.id: w for w in db.scalars(select(Vocabulary).where(Vocabulary.id.in_([s.word_id for s in revisable])))} if revisable else {}
    ranked = sorted(revisable, key=lambda s: _rank_key(s, words[s.word_id], now))

    # Least recently answered question first, so the same question is not served again while others exist.
    question_ids = {q.id for qs in candidates.values() for q in qs}
    last_answered: dict[uuid.UUID, datetime] = {}
    if question_ids:
        for question_id, at in db.execute(
            select(QuestionAnswer.question_id, func.max(QuestionAnswer.created_at))
            .where(QuestionAnswer.user_id == user.id, QuestionAnswer.submission_id.is_not(None), QuestionAnswer.question_id.in_(question_ids))
            .group_by(QuestionAnswer.question_id)
        ):
            last_answered[question_id] = mastery.as_utc(at)

    def question_key(q: Question):
        at = last_answered.get(q.id)
        return (at is not None, at or datetime.min.replace(tzinfo=timezone.utc), q.sort_order, str(q.id))

    chosen: list[Question] = []
    chosen_ids: set[uuid.UUID] = set()
    out_words: list[RevisionWord] = []
    for state in ranked:
        if len(out_words) >= limit:
            break
        options = sorted(candidates[state.word_id], key=question_key)
        if not any(q.id in chosen_ids for q in options):  # a multi-word question chosen earlier may already cover it
            chosen.append(options[0])
            chosen_ids.add(options[0].id)
        word = words[state.word_id]
        out_words.append(RevisionWord(id=word.id, word=word.word, status=state.status, last_reviewed_at=state.last_reviewed_at))

    interface = content._interface_code(user)
    return RevisionOut(
        summary=RevisionSummary(
            needs_review=summary[mastery.NEEDS_REVIEW], learning=summary[mastery.LEARNING], mastered=summary[mastery.MASTERED],
            total_words=len(word_states), due_count=len(revisable),
        ),
        words=out_words,
        questions=[content._question_out(q, interface) for q in chosen],
    )
