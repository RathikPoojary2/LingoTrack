"""Unit locking, learner progress and vocabulary history.

Lock state is always computed here from the learner's saved progress and the course ordering, so content
endpoints and progress endpoints apply identical rules.
"""
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import exists, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.models.course import Course, Section, Unit
from app.models.progress import UnitProgress, UserVocabulary
from app.models.question import Question
from app.models.user import User
from app.models.vocabulary import Vocabulary, VocabularyTranslation
from app.schemas.progress import (
    CourseProgress,
    LastScore,
    ProgressOut,
    UnitProgressItem,
    VocabularyHistoryItem,
    VocabularyPage,
)
from app.services import mastery
from app.services.meanings import FALLBACK_LANGUAGE, pick_translation

LOCKED, AVAILABLE, IN_PROGRESS, COMPLETED = "locked", "available", "in_progress", "completed"
UNIT_LOCKED = "Unit locked"
NOT_STARTED = "Unit not started"


def now() -> datetime:
    return datetime.now(timezone.utc)


def percent_half_up(correct: int, total: int) -> int:
    """Display percentage rounded half up using integers only. Never used to decide pass/fail."""
    return (200 * correct + total) // (2 * total)


def passes(correct: int, total: int, threshold_percent: int) -> bool:
    """The pass rule. Integer arithmetic, no rounding."""
    return correct * 100 >= threshold_percent * total


@dataclass(frozen=True)
class UnitState:
    unit: Unit
    section: Section
    course: Course
    status: str
    progress: UnitProgress | None

    @property
    def is_locked(self) -> bool:
        return self.status == LOCKED


def unit_states(db: Session, user: User) -> dict[uuid.UUID, UnitState]:
    """Ordered map of every visible unit (published chain, learner's language) to its status.

    The path is one sequence ordered by course level, course slug, section order and unit order. The first
    unit is always available; each later unit unlocks once the previous published unit has met its
    completion requirement (passed_at). Once a unit's requirement is met it stays completed and accessible.
    """
    rows = db.execute(
        select(Unit, Section, Course)
        .join(Section, Unit.section_id == Section.id)
        .join(Course, Section.course_id == Course.id)
        .where(
            Unit.is_published,
            Section.is_published,
            Course.is_published,
            Course.language_code == user.learning_settings.learning_language_code,
        )
        .order_by(Course.level, Course.slug, Section.sort_order, Unit.sort_order)
    ).all()
    progress = {p.unit_id: p for p in db.scalars(select(UnitProgress).where(UnitProgress.user_id == user.id))}

    states: dict[uuid.UUID, UnitState] = {}
    previous_met = True  # the first unit has no prerequisite
    for unit, section, course in rows:
        p = progress.get(unit.id)
        met = p is not None and p.passed_at is not None
        if met:
            status = COMPLETED
        elif not previous_met:
            status = LOCKED
        elif p is not None:
            status = IN_PROGRESS
        else:
            status = AVAILABLE
        states[unit.id] = UnitState(unit, section, course, status, p)
        previous_met = met
    return states


def open_unit_ids(states: dict[uuid.UUID, UnitState]) -> set[uuid.UUID]:
    """Units a learner can answer practice questions in: unlocked AND started (what the answer endpoint accepts)."""
    return {unit_id for unit_id, state in states.items() if not state.is_locked and state.progress is not None}


def require_access(db: Session, user: User, unit: Unit) -> UnitState:
    """403 'Unit locked' unless the learner may use this (already visible) unit."""
    state = unit_states(db, user).get(unit.id)
    if state is None:
        raise HTTPException(404, "Unit not found")
    if state.is_locked:
        raise HTTPException(403, UNIT_LOCKED)
    return state


def next_unit_after(db: Session, user: User, unit_id: uuid.UUID) -> Unit | None:
    ordered = list(unit_states(db, user).values())
    for index, state in enumerate(ordered):
        if state.unit.id == unit_id:
            return ordered[index + 1].unit if index + 1 < len(ordered) else None
    return None


def lock_progress(db: Session, user: User, unit: Unit) -> UnitProgress:
    """Fetch the learner's progress row for update (serialises their concurrent submissions); 409 if not started."""
    progress = db.scalar(
        select(UnitProgress).where(UnitProgress.user_id == user.id, UnitProgress.unit_id == unit.id).with_for_update()
    )
    if progress is None:
        raise HTTPException(409, NOT_STARTED)
    return progress


def challenge_counts(db: Session, unit_ids: list[uuid.UUID]) -> dict[uuid.UUID, int]:
    if not unit_ids:
        return {}
    rows = db.execute(
        select(Question.unit_id, func.count())
        .where(Question.unit_id.in_(unit_ids), Question.is_published, Question.is_challenge)
        .group_by(Question.unit_id)
    )
    return {unit_id: count for unit_id, count in rows}


def _item(state: UnitState, challenge_count: int) -> UnitProgressItem:
    p = state.progress
    last = None
    if p is not None and p.last_total:
        last = LastScore(correct=p.last_correct, total=p.last_total, percent=percent_half_up(p.last_correct, p.last_total))
    return UnitProgressItem(
        unit_id=state.unit.id,
        slug=state.unit.slug,
        title=state.unit.title,
        section_id=state.section.id,
        section_title=state.section.title,
        status=state.status,
        is_locked=state.is_locked,
        passed=p is not None and p.passed_at is not None,
        attempts_count=p.attempts_count if p is not None else 0,
        last_score=last,
        challenge_question_count=challenge_count,
    )


def unit_item(db: Session, user: User, unit_id: uuid.UUID) -> UnitProgressItem:
    state = unit_states(db, user)[unit_id]
    return _item(state, challenge_counts(db, [unit_id]).get(unit_id, 0))


# --- start / complete -------------------------------------------------------------------------------

def start_unit(db: Session, user: User, unit: Unit) -> UnitProgressItem:
    """Idempotent. Creates the progress row and records the unit's vocabulary as encountered."""
    require_access(db, user, unit)

    if db.get(UnitProgress, (user.id, unit.id)) is None:
        try:
            with db.begin_nested():
                db.add(UnitProgress(user_id=user.id, unit_id=unit.id, started_at=now()))
                db.flush()
        except IntegrityError:
            pass  # a concurrent start created it first

    word_ids = list(db.scalars(select(Vocabulary.id).where(Vocabulary.unit_id == unit.id)))
    seen = set(db.scalars(
        select(UserVocabulary.vocabulary_id).where(UserVocabulary.user_id == user.id, UserVocabulary.vocabulary_id.in_(word_ids))
    )) if word_ids else set()
    for word_id in word_ids:
        if word_id in seen:
            continue
        try:
            with db.begin_nested():
                db.add(UserVocabulary(user_id=user.id, vocabulary_id=word_id, first_seen_at=now()))
                db.flush()
        except IntegrityError:
            pass  # recorded concurrently
    db.commit()
    return unit_item(db, user, unit.id)


def complete_unit(db: Session, user: User, unit: Unit) -> UnitProgressItem:
    """Complete a unit that has no challenge questions. Idempotent."""
    require_access(db, user, unit)
    progress = lock_progress(db, user, unit)
    if challenge_counts(db, [unit.id]).get(unit.id, 0) > 0:
        db.rollback()
        raise HTTPException(409, "This unit has a challenge; submit it with POST /units/{id}/challenge")
    moment = now()
    if progress.completed_at is None:
        progress.completed_at = moment
    if progress.passed_at is None:
        progress.passed_at = moment  # requirement met; no score and no pass test for unscored units
    db.commit()
    return unit_item(db, user, unit.id)


# --- progress overview ---------------------------------------------------------------------------------

def get_progress(db: Session, user: User, course_id: uuid.UUID | None) -> ProgressOut:
    states = unit_states(db, user)
    counts = challenge_counts(db, list(states))
    by_course: dict[uuid.UUID, list[UnitState]] = {}
    courses: dict[uuid.UUID, Course] = {}
    for state in states.values():
        by_course.setdefault(state.course.id, []).append(state)
        courses[state.course.id] = state.course

    if course_id is not None:
        visible = db.scalar(
            select(Course.id).where(
                Course.id == course_id, Course.is_published,
                Course.language_code == user.learning_settings.learning_language_code,
            )
        )
        if visible is None:
            raise HTTPException(404, "Course not found")
        by_course = {course_id: by_course.get(course_id, [])}
        courses.setdefault(course_id, db.get(Course, course_id))

    out = []
    for cid, units in by_course.items():
        course = courses[cid]
        completed = sum(1 for s in units if s.status == COMPLETED)
        total = len(units)
        out.append(
            CourseProgress(
                course_id=cid, title=course.title, level=course.level, units_total=total, units_completed=completed,
                percent_complete=percent_half_up(completed, total) if total else 0,
                units=[_item(s, counts.get(s.unit.id, 0)) for s in units],
            )
        )
    return ProgressOut(courses=out)


# --- vocabulary history ------------------------------------------------------------------------------------

def _like_pattern(text: str) -> str:
    escaped = text.strip().lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def list_vocabulary(
    db: Session, user: User, q: str | None, limit: int, offset: int, status: str | None = None
) -> VocabularyPage:
    interface = user.learning_settings.interface_language_code
    states = mastery.word_states(db, user)
    base = (
        select(Vocabulary)
        .join(UserVocabulary, UserVocabulary.vocabulary_id == Vocabulary.id)
        .join(Unit, Vocabulary.unit_id == Unit.id)
        .join(Section, Unit.section_id == Section.id)
        .join(Course, Section.course_id == Course.id)
        .where(
            UserVocabulary.user_id == user.id,
            Unit.is_published, Section.is_published, Course.is_published,
            Course.language_code == user.learning_settings.learning_language_code,
        )
    )
    if q and q.strip():
        pattern = _like_pattern(q)
        meaning_match = exists().where(
            VocabularyTranslation.vocabulary_id == Vocabulary.id,
            VocabularyTranslation.language_code.in_([interface, FALLBACK_LANGUAGE]),
            func.lower(VocabularyTranslation.meaning).like(pattern, escape="\\"),
        )
        base = base.where(or_(func.lower(Vocabulary.word).like(pattern, escape="\\"), meaning_match))

    if status is not None:
        base = base.where(Vocabulary.id.in_([word_id for word_id, state in states.items() if state.status == status]))

    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    words = db.scalars(
        base.options(selectinload(Vocabulary.translations))
        .order_by(func.lower(Vocabulary.word), Vocabulary.word, Vocabulary.id)
        .limit(limit).offset(offset)
    )
    items = []
    for word in words:
        meaning, language, fallback = pick_translation(word.translations, interface, lambda r: r.meaning)
        items.append(
            VocabularyHistoryItem(
                id=word.id, word=word.word, pronunciation=word.pronunciation, audio_ref=word.audio_ref,
                meaning=meaning, meaning_language=language, is_fallback=fallback,
                status=states[word.id].status, last_reviewed_at=states[word.id].last_reviewed_at,
            )
        )
    return VocabularyPage(items=items, total=total, limit=limit, offset=offset)
