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
from app.models.progress import QuestionAnswer, UnitProgress, UserVocabulary
from app.models.question import Question
from app.models.user import User
from app.models.vocabulary import Sentence, Vocabulary, VocabularyTranslation
from app.schemas.progress import (
    AnswerPayload,
    AnswerResult,
    CheckpointChallengeOut,
    CheckpointPracticeFeedbackOut,
    CheckpointPracticeOut,
    CheckpointPracticeSummary,
    CheckpointSaveRequest,
    CheckpointStateOut,
    CheckpointSyncOut,
    CourseProgress,
    LastScore,
    LessonCheckpointIn,
    LessonCheckpointOut,
    ProgressOut,
    UnitProgressItem,
    VocabularyHistoryItem,
    VocabularyPage,
)
from app.services import answers as answer_rules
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
        select(UnitProgress)
        .where(UnitProgress.user_id == user.id, UnitProgress.unit_id == unit.id)
        .with_for_update()
        .execution_options(populate_existing=True)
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
    progress.lesson_checkpoint = None
    progress.checkpoint_version = (progress.checkpoint_version or 0) + 1
    progress.checkpoint_updated_at = moment
    db.commit()
    return unit_item(db, user, unit.id)


# --- cross-device lesson checkpoints ----------------------------------------------------------------

def _unit_course(db: Session, unit: Unit) -> Course:
    course = db.scalar(select(Course).join(Section, Section.course_id == Course.id).where(Section.id == unit.section_id))
    if course is None:
        raise HTTPException(404, "Unit not found")
    return course


def _unit_published_questions(db: Session, unit_id: uuid.UUID) -> list[Question]:
    return list(
        db.scalars(
            select(Question)
            .where(Question.unit_id == unit_id, Question.is_published)
            .options(selectinload(Question.options))
            .order_by(Question.sort_order, Question.id)
        )
    )


def _validate_draft_answer(question: Question, payload: AnswerPayload) -> dict:
    """Validate draft challenge answer shapes against the question's options without scoring or revealing correctness."""
    by_id = {opt.id: opt for opt in question.options}
    if question.type in answer_rules.SINGLE_CHOICE:
        if payload.option_id is None or payload.option_ids is not None or payload.pairs is not None:
            raise HTTPException(422, "Invalid draft answer shape for single-choice question")
        if payload.option_id not in by_id:
            raise HTTPException(422, "Draft answer references an unknown option")
        return {"option_id": str(payload.option_id)}
    if question.type in answer_rules.TILES:
        if payload.option_ids is None or payload.option_id is not None or payload.pairs is not None:
            raise HTTPException(422, "Invalid draft answer shape for tile question")
        seen: set[uuid.UUID] = set()
        for oid in payload.option_ids:
            if oid not in by_id or oid in seen:
                raise HTTPException(422, "Draft answer references invalid or duplicate tile options")
            seen.add(oid)
        return {"option_ids": [str(oid) for oid in payload.option_ids]}
    if question.type in answer_rules.MATCHING:
        if payload.pairs is None or payload.option_id is not None or payload.option_ids is not None:
            raise HTTPException(422, "Invalid draft answer shape for matching question")
        left_seen: set[uuid.UUID] = set()
        right_seen: set[uuid.UUID] = set()
        normalized_pairs = []
        for pair in payload.pairs:
            left_opt = by_id.get(pair.left_id)
            right_opt = by_id.get(pair.right_id)
            if left_opt is None or left_opt.side != "left" or right_opt is None or right_opt.side != "right":
                raise HTTPException(422, "Draft matching pair references invalid options")
            if pair.left_id in left_seen or pair.right_id in right_seen:
                raise HTTPException(422, "Draft matching pairs contain duplicate options")
            left_seen.add(pair.left_id)
            right_seen.add(pair.right_id)
            normalized_pairs.append({"left_id": str(pair.left_id), "right_id": str(pair.right_id)})
        return {"pairs": normalized_pairs}
    raise HTTPException(422, "Unsupported question type")


def _normalize_checkpoint(db: Session, user: User, unit: Unit, payload: LessonCheckpointIn) -> dict:
    vocab_count = db.scalar(select(func.count()).select_from(Vocabulary).where(Vocabulary.unit_id == unit.id)) or 0
    sentence_count = db.scalar(select(func.count()).select_from(Sentence).where(Sentence.unit_id == unit.id)) or 0
    questions = _unit_published_questions(db, unit.id)
    practice_questions = [q for q in questions if not q.is_challenge]
    challenge_questions = [q for q in questions if q.is_challenge]
    practice_by_id = {q.id: q for q in practice_questions}
    challenge_by_id = {q.id: q for q in challenge_questions}

    if payload.step in ("vocab", "speak") and vocab_count == 0:
        raise HTTPException(422, "Unit has no vocabulary")
    if payload.step == "sentences" and sentence_count == 0:
        raise HTTPException(422, "Unit has no sentences")
    if payload.step == "practice" and not practice_questions:
        raise HTTPException(422, "Unit has no practice questions")
    if payload.step == "challenge" and not challenge_questions:
        raise HTTPException(422, "Unit has no challenge questions")

    vocab_index = max(0, min(payload.vocab_index, vocab_count - 1)) if vocab_count > 0 else 0
    speak_index = max(0, min(payload.speak_index, vocab_count - 1)) if vocab_count > 0 else 0

    practice_dict: dict | None = None
    if payload.practice is not None:
        if not practice_questions:
            raise HTTPException(422, "Unit has no practice questions")
        seen_correct: list[str] = []
        seen_set: set[uuid.UUID] = set()
        for qid in payload.practice.correct_ids:
            if qid not in practice_by_id:
                raise HTTPException(422, "Checkpoint references a question outside this unit's practice set")
            if qid not in seen_set:
                seen_set.add(qid)
                seen_correct.append(str(qid))

        eliminated_norm: dict[str, list[str]] = {}
        for qid, opt_ids in payload.practice.eliminated_by_question.items():
            q = practice_by_id.get(qid)
            if q is None:
                raise HTTPException(422, "Checkpoint eliminated options reference an unknown practice question")
            valid_opt_ids = {o.id for o in q.options}
            filtered_opts: list[str] = []
            for oid in opt_ids:
                if oid not in valid_opt_ids:
                    raise HTTPException(422, "Checkpoint eliminated option does not belong to its question")
                s_oid = str(oid)
                if s_oid not in filtered_opts:
                    filtered_opts.append(s_oid)
            if filtered_opts:
                eliminated_norm[str(qid)] = filtered_opts

        submission_str: str | None = None
        if payload.practice.last_submission_id is not None:
            answer_row = db.scalar(
                select(QuestionAnswer).where(
                    QuestionAnswer.user_id == user.id,
                    QuestionAnswer.submission_id == payload.practice.last_submission_id,
                )
            )
            if answer_row is None or answer_row.question_id not in practice_by_id:
                raise HTTPException(422, "Checkpoint last_submission_id is invalid for this user and unit")
            submission_str = str(payload.practice.last_submission_id)

        practice_dict = {
            "index": max(0, min(payload.practice.index, len(practice_questions) - 1)),
            "xp": min(payload.practice.xp, len(practice_questions) * 100),
            "correct_ids": seen_correct,
            "eliminated_by_question": eliminated_norm,
            "last_submission_id": submission_str,
        }

    summary_dict: dict | None = None
    if payload.practice_summary is not None:
        if payload.practice_summary.total > len(practice_questions) or payload.practice_summary.correct > payload.practice_summary.total:
            raise HTTPException(422, "Invalid practice summary counts")
        summary_dict = {
            "total": payload.practice_summary.total,
            "correct": payload.practice_summary.correct,
            "xp": min(payload.practice_summary.xp, len(practice_questions) * 100),
        }

    challenge_dict: dict | None = None
    if payload.challenge is not None:
        if not challenge_questions:
            raise HTTPException(422, "Unit has no challenge questions")
        answers_norm: dict[str, dict] = {}
        for qid, draft_ans in payload.challenge.answers.items():
            q = challenge_by_id.get(qid)
            if q is None:
                raise HTTPException(422, "Checkpoint challenge answer references an unknown challenge question")
            answers_norm[str(qid)] = _validate_draft_answer(q, draft_ans)
        challenge_dict = {
            "started": bool(payload.challenge.started),
            "index": max(0, min(payload.challenge.index, len(challenge_questions) - 1)),
            "answers": answers_norm,
        }

    return {
        "step": payload.step,
        "vocab_index": vocab_index,
        "speak_started": bool(payload.speak_started),
        "speak_index": speak_index,
        "practice": practice_dict,
        "practice_summary": summary_dict,
        "challenge": challenge_dict,
    }


def _hydrate_checkpoint(
    db: Session,
    user: User,
    unit: Unit,
    raw: dict | None,
    *,
    passed: bool,
    passed_at: datetime | None,
    updated_at: datetime | None,
) -> LessonCheckpointOut | None:
    if not raw or not isinstance(raw, dict):
        return None
    if passed and (passed_at is None or updated_at is None or updated_at <= passed_at):
        return None

    questions = _unit_published_questions(db, unit.id)
    practice_questions = [q for q in questions if not q.is_challenge]
    challenge_questions = [q for q in questions if q.is_challenge]
    practice_by_id = {str(q.id): q for q in practice_questions}
    challenge_by_id = {str(q.id): q for q in challenge_questions}

    step = raw.get("step", "intro")
    if step not in ("intro", "vocab", "speak", "sentences", "practice", "challenge"):
        step = "intro"

    practice_out: CheckpointPracticeOut | None = None
    raw_practice = raw.get("practice")
    if isinstance(raw_practice, dict) and practice_questions:
        correct_ids = [uuid.UUID(qid) for qid in raw_practice.get("correct_ids", []) if qid in practice_by_id]
        elim_out: dict[uuid.UUID, list[uuid.UUID]] = {}
        raw_elim = raw_practice.get("eliminated_by_question") or {}
        if isinstance(raw_elim, dict):
            for qid_str, opt_list in raw_elim.items():
                q = practice_by_id.get(qid_str)
                if q is None or not isinstance(opt_list, list):
                    continue
                valid_opts = {str(o.id): o.id for o in q.options}
                mapped = [valid_opts[oid] for oid in opt_list if isinstance(oid, str) and oid in valid_opts]
                if mapped:
                    elim_out[q.id] = mapped

        feedback_out: CheckpointPracticeFeedbackOut | None = None
        sub_id_raw = raw_practice.get("last_submission_id")
        if isinstance(sub_id_raw, str):
            try:
                sub_uuid = uuid.UUID(sub_id_raw)
            except ValueError:
                sub_uuid = None
            if sub_uuid is not None:
                row = db.scalar(
                    select(QuestionAnswer).where(
                        QuestionAnswer.user_id == user.id,
                        QuestionAnswer.submission_id == sub_uuid,
                    )
                )
                q = practice_by_id.get(str(row.question_id)) if row is not None else None
                if row is not None and q is not None:
                    feedback_out = CheckpointPracticeFeedbackOut(
                        question_id=row.question_id,
                        submission_id=sub_uuid,
                        answer=AnswerPayload.model_validate(row.answer),
                        result=AnswerResult(
                            result="correct" if row.is_correct else "incorrect",
                            explanation=q.explanation,
                            xp_awarded=row.xp_awarded,
                            attempt_number=row.attempt_number,
                        ),
                    )

        idx = int(raw_practice.get("index", 0) or 0)
        practice_out = CheckpointPracticeOut(
            index=max(0, min(idx, len(practice_questions) - 1)),
            xp=max(0, int(raw_practice.get("xp", 0) or 0)),
            correct_ids=correct_ids,
            eliminated_by_question=elim_out,
            feedback=feedback_out,
        )

    summary_out: CheckpointPracticeSummary | None = None
    raw_summary = raw.get("practice_summary")
    if isinstance(raw_summary, dict):
        try:
            summary_out = CheckpointPracticeSummary.model_validate(raw_summary)
        except Exception:
            summary_out = None

    challenge_out: CheckpointChallengeOut | None = None
    raw_challenge = raw.get("challenge")
    if isinstance(raw_challenge, dict) and challenge_questions:
        answers_out: dict[uuid.UUID, AnswerPayload] = {}
        raw_answers = raw_challenge.get("answers") or {}
        if isinstance(raw_answers, dict):
            for qid_str, ans_raw in raw_answers.items():
                q = challenge_by_id.get(qid_str)
                if q is None or not isinstance(ans_raw, dict):
                    continue
                try:
                    parsed = AnswerPayload.model_validate(ans_raw)
                    _validate_draft_answer(q, parsed)
                    answers_out[q.id] = parsed
                except Exception:
                    continue
        c_idx = int(raw_challenge.get("index", 0) or 0)
        challenge_out = CheckpointChallengeOut(
            started=bool(raw_challenge.get("started", False)),
            index=max(0, min(c_idx, len(challenge_questions) - 1)),
            answers=answers_out,
        )

    return LessonCheckpointOut(
        step=step,
        vocab_index=max(0, int(raw.get("vocab_index", 0) or 0)),
        speak_started=bool(raw.get("speak_started", False)),
        speak_index=max(0, int(raw.get("speak_index", 0) or 0)),
        practice=practice_out,
        practice_summary=summary_out,
        challenge=challenge_out,
    )


def get_lesson_checkpoint(db: Session, user: User, unit: Unit) -> CheckpointStateOut:
    require_access(db, user, unit)
    course = _unit_course(db, unit)
    progress = db.get(UnitProgress, (user.id, unit.id))
    if progress is None:
        return CheckpointStateOut(
            unit_id=unit.id,
            course_id=course.id,
            language_code=course.language_code,
            version=0,
            updated_at=None,
            passed=False,
            checkpoint=None,
        )
    passed = progress.passed_at is not None
    checkpoint = _hydrate_checkpoint(
        db, user, unit, progress.lesson_checkpoint,
        passed=passed, passed_at=progress.passed_at, updated_at=progress.checkpoint_updated_at,
    )
    return CheckpointStateOut(
        unit_id=unit.id,
        course_id=course.id,
        language_code=course.language_code,
        version=progress.checkpoint_version or 0,
        updated_at=progress.checkpoint_updated_at,
        passed=passed,
        checkpoint=checkpoint,
    )


def save_lesson_checkpoint(db: Session, user: User, unit: Unit, body: CheckpointSaveRequest) -> CheckpointSyncOut:
    require_access(db, user, unit)
    course = _unit_course(db, unit)
    progress = lock_progress(db, user, unit)
    current_version = progress.checkpoint_version or 0
    passed = progress.passed_at is not None
    updated_at = progress.checkpoint_updated_at

    if body.base_version != current_version or passed:
        existing_cp = None if passed else _hydrate_checkpoint(
            db, user, unit, progress.lesson_checkpoint,
            passed=passed, passed_at=progress.passed_at, updated_at=updated_at,
        )
        db.rollback()
        return CheckpointSyncOut(
            unit_id=unit.id,
            course_id=course.id,
            language_code=course.language_code,
            version=current_version,
            updated_at=updated_at,
            passed=passed,
            checkpoint=existing_cp,
            applied=False,
            conflict=True,
        )

    normalized = _normalize_checkpoint(db, user, unit, body.checkpoint)
    moment = now()
    progress.lesson_checkpoint = normalized
    progress.checkpoint_version = current_version + 1
    progress.checkpoint_updated_at = moment
    db.commit()

    hydrated = _hydrate_checkpoint(
        db, user, unit, normalized,
        passed=passed, passed_at=progress.passed_at, updated_at=moment,
    )
    return CheckpointSyncOut(
        unit_id=unit.id,
        course_id=course.id,
        language_code=course.language_code,
        version=progress.checkpoint_version,
        updated_at=moment,
        passed=passed,
        checkpoint=hydrated,
        applied=True,
        conflict=False,
    )


def reset_lesson_checkpoint(
    db: Session, user: User, unit: Unit, *, base_version: int
) -> CheckpointSyncOut:
    """Clear the unit's in-progress checkpoint and bump version; requires matching base_version."""
    if base_version < 0:
        raise HTTPException(422, "Invalid base_version")
    require_access(db, user, unit)
    course = _unit_course(db, unit)
    progress = db.scalar(
        select(UnitProgress)
        .where(UnitProgress.user_id == user.id, UnitProgress.unit_id == unit.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if progress is None:
        if base_version != 0:
            return CheckpointSyncOut(
                unit_id=unit.id,
                course_id=course.id,
                language_code=course.language_code,
                version=0,
                updated_at=None,
                passed=False,
                checkpoint=None,
                applied=False,
                conflict=True,
            )
        return CheckpointSyncOut(
            unit_id=unit.id,
            course_id=course.id,
            language_code=course.language_code,
            version=0,
            updated_at=None,
            passed=False,
            checkpoint=None,
            applied=True,
            conflict=False,
        )

    current_version = progress.checkpoint_version or 0
    passed = progress.passed_at is not None
    updated_at = progress.checkpoint_updated_at
    if base_version != current_version:
        existing_cp = None if passed else _hydrate_checkpoint(
            db, user, unit, progress.lesson_checkpoint,
            passed=passed, passed_at=progress.passed_at, updated_at=updated_at,
        )
        db.rollback()
        return CheckpointSyncOut(
            unit_id=unit.id,
            course_id=course.id,
            language_code=course.language_code,
            version=current_version,
            updated_at=updated_at,
            passed=passed,
            checkpoint=existing_cp,
            applied=False,
            conflict=True,
        )

    moment = now()
    progress.lesson_checkpoint = None
    progress.checkpoint_version = current_version + 1
    progress.checkpoint_updated_at = moment
    db.commit()
    return CheckpointSyncOut(
        unit_id=unit.id,
        course_id=course.id,
        language_code=course.language_code,
        version=progress.checkpoint_version,
        updated_at=moment,
        passed=passed,
        checkpoint=None,
        applied=True,
        conflict=False,
    )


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
