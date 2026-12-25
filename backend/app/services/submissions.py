"""Practice answers and unit challenge submissions.

Each submission is one database transaction. The learner's unit_progress row is locked (SELECT ... FOR UPDATE
on PostgreSQL) while attempt numbers and XP are decided, and the unique constraints / partial unique indexes
are the backstop: on a conflict the request rolls back, checks for an idempotent replay, and otherwise retries.
"""
import uuid

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.models.course import Unit
from app.models.progress import ChallengeAttempt, QuestionAnswer
from app.models.question import Question
from app.models.user import User
from app.schemas.progress import (
    AnswerRequest,
    AnswerResult,
    ChallengeRequest,
    ChallengeResult,
    NextUnit,
    QuestionResult,
)
from app.services import answers as answer_rules
from app.services import content, progress as progress_service

PRACTICE_XP = 10
CHALLENGE_XP = 50
MAX_ATTEMPTS = 3
KEY_REUSED = "This idempotency key was already used with a different request"


def _result_label(is_correct: bool) -> str:
    return "correct" if is_correct else "incorrect"


# --- practice answers ---------------------------------------------------------------------------------

def _practice_result(db: Session, row: QuestionAnswer) -> AnswerResult:
    explanation = db.scalar(select(Question.explanation).where(Question.id == row.question_id))
    return AnswerResult(
        result=_result_label(row.is_correct), explanation=explanation, xp_awarded=row.xp_awarded,
        attempt_number=row.attempt_number,
    )


def _practice_replay(db: Session, user: User, question_id: uuid.UUID, body: AnswerRequest, fingerprint: str) -> AnswerResult | None:
    existing = db.scalar(
        select(QuestionAnswer).where(QuestionAnswer.user_id == user.id, QuestionAnswer.submission_id == body.submission_id)
    )
    if existing is None:
        return None
    if existing.question_id != question_id or existing.request_hash != fingerprint:
        raise HTTPException(409, KEY_REUSED)
    return _practice_result(db, existing)


def submit_practice_answer(db: Session, user: User, question_id: uuid.UUID, body: AnswerRequest) -> AnswerResult:
    fingerprint = answer_rules.answer_fingerprint(question_id, body.answer)
    replay = _practice_replay(db, user, question_id, body, fingerprint)
    if replay is not None:
        return replay

    question = db.scalar(
        select(Question).where(Question.id == question_id, Question.is_published).options(selectinload(Question.options))
    )
    if question is None:
        raise HTTPException(404, "Question not found")
    try:
        unit = content.visible_unit(db, user, question.unit_id)  # unpublished or other-language unit
    except HTTPException:
        # Same response as an unknown question id, so hidden content cannot be told apart from missing content.
        raise HTTPException(404, "Question not found")
    progress_service.require_access(db, user, unit)  # 403 when locked
    if question.is_challenge:
        raise HTTPException(409, "This question is part of the unit challenge; submit it with the challenge")

    is_correct = answer_rules.evaluate(question, body.answer)  # 422 for malformed answers
    canonical = answer_rules.canonical_answer(body.answer)

    for _ in range(MAX_ATTEMPTS):
        progress_service.lock_progress(db, user, unit)  # 409 if the unit was not started
        # An identical request may have committed while we waited for the lock: return its stored result.
        replay = _practice_replay(db, user, question_id, body, fingerprint)
        if replay is not None:
            db.rollback()  # nothing to write; release the row lock
            return replay
        last = db.scalar(
            select(func.max(QuestionAnswer.attempt_number)).where(
                QuestionAnswer.user_id == user.id, QuestionAnswer.question_id == question.id
            )
        )
        xp = 0
        if is_correct:
            already_awarded = db.scalar(
                select(func.count()).select_from(QuestionAnswer).where(
                    QuestionAnswer.user_id == user.id, QuestionAnswer.question_id == question.id, QuestionAnswer.xp_awarded > 0
                )
            )
            xp = 0 if already_awarded else PRACTICE_XP
        row = QuestionAnswer(
            user_id=user.id, question_id=question.id, submission_id=body.submission_id,
            attempt_number=(last or 0) + 1, answer=canonical, is_correct=is_correct, xp_awarded=xp,
            request_hash=fingerprint,
        )
        db.add(row)
        try:
            db.commit()
            return _practice_result(db, row)
        except IntegrityError:
            db.rollback()
            replay = _practice_replay(db, user, question_id, body, fingerprint)
            if replay is not None:
                return replay
            # otherwise a concurrent request took our attempt number or the XP slot: recompute and retry
    raise HTTPException(409, "Concurrent submissions conflicted; please retry")


# --- unit challenge ---------------------------------------------------------------------------------------

def _challenge_hash(body: ChallengeRequest) -> str:
    return answer_rules.fingerprint(
        sorted(
            ({"question_id": str(a.question_id), "answer": answer_rules.canonical_answer(a.answer)} for a in body.answers),
            key=lambda item: item["question_id"],
        )
    )


def _challenge_result(db: Session, user: User, unit: Unit, attempt: ChallengeAttempt) -> ChallengeResult:
    rows = db.execute(
        select(QuestionAnswer, Question.explanation, Question.sort_order)
        .join(Question, Question.id == QuestionAnswer.question_id)
        .where(QuestionAnswer.challenge_attempt_id == attempt.id)
        .order_by(Question.sort_order)
    ).all()
    next_unit = None
    # Decided from the stored attempts only (this attempt, or an earlier passing one), never from the unit's
    # current state, so replaying an old attempt returns exactly what it returned originally.
    passed_by_then = attempt.passed or bool(
        db.scalar(
            select(func.count()).select_from(ChallengeAttempt).where(
                ChallengeAttempt.user_id == user.id,
                ChallengeAttempt.unit_id == unit.id,
                ChallengeAttempt.attempt_number < attempt.attempt_number,
                ChallengeAttempt.passed,
            )
        )
    )
    if passed_by_then:
        following = progress_service.next_unit_after(db, user, unit.id)
        if following is not None:
            next_unit = NextUnit(id=following.id, title=following.title)
    return ChallengeResult(
        attempt_number=attempt.attempt_number,
        correct_count=attempt.correct_count,
        total_count=attempt.total_count,
        percent=progress_service.percent_half_up(attempt.correct_count, attempt.total_count),
        passed=attempt.passed,
        pass_threshold_percent=attempt.pass_threshold_percent,
        xp_awarded=attempt.xp_awarded,
        next_unit=next_unit,
        # Fresh responses and replays both come through here, so they cannot disagree: a failed attempt never
        # reveals which questions were right or wrong, or their explanations.
        results=[
            QuestionResult(question_id=row.question_id, result=_result_label(row.is_correct), explanation=explanation)
            for row, explanation, _ in rows
        ] if attempt.passed else None,
    )


def _challenge_replay(db: Session, user: User, unit: Unit, body: ChallengeRequest, fingerprint: str) -> ChallengeResult | None:
    existing = db.scalar(
        select(ChallengeAttempt).where(ChallengeAttempt.user_id == user.id, ChallengeAttempt.attempt_id == body.attempt_id)
    )
    if existing is None:
        return None
    if existing.unit_id != unit.id or existing.request_hash != fingerprint:
        raise HTTPException(409, KEY_REUSED)
    return _challenge_result(db, user, unit, existing)


def submit_challenge(db: Session, user: User, unit_id: uuid.UUID, body: ChallengeRequest) -> ChallengeResult:
    unit = content.visible_unit(db, user, unit_id)  # 404
    progress_service.require_access(db, user, unit)  # 403
    fingerprint = _challenge_hash(body)
    replay = _challenge_replay(db, user, unit, body, fingerprint)
    if replay is not None:
        return replay

    questions = list(
        db.scalars(
            select(Question)
            .where(Question.unit_id == unit.id, Question.is_published, Question.is_challenge)
            .options(selectinload(Question.options))
            .order_by(Question.sort_order)
        )
    )
    if not questions:
        raise HTTPException(409, "This unit has no challenge; complete it with POST /units/{id}/complete")

    submitted = [a.question_id for a in body.answers]
    if len(set(submitted)) != len(submitted):
        raise HTTPException(422, "Each challenge question must be answered exactly once")
    if set(submitted) != {q.id for q in questions}:
        raise HTTPException(422, "Answer every question of the unit challenge, and only those questions")

    by_id = {q.id: q for q in questions}
    evaluated = []  # (question, canonical answer, is_correct); any malformed answer rejects the whole request (422)
    for item in body.answers:
        question = by_id[item.question_id]
        evaluated.append((question, answer_rules.canonical_answer(item.answer), answer_rules.evaluate(question, item.answer)))

    total = len(evaluated)
    correct = sum(1 for _, _, ok in evaluated if ok)
    threshold = unit.pass_threshold_percent
    passed = progress_service.passes(correct, total, threshold)

    for _ in range(MAX_ATTEMPTS):
        progress = progress_service.lock_progress(db, user, unit)  # 409 if the unit was not started
        # An identical request may have committed while we waited for the lock: return its stored result.
        replay = _challenge_replay(db, user, unit, body, fingerprint)
        if replay is not None:
            db.rollback()  # nothing to write; release the row lock
            return replay
        last_number = db.scalar(
            select(func.max(ChallengeAttempt.attempt_number)).where(
                ChallengeAttempt.user_id == user.id, ChallengeAttempt.unit_id == unit.id
            )
        )
        xp = 0
        if passed:
            already_awarded = db.scalar(
                select(func.count()).select_from(ChallengeAttempt).where(
                    ChallengeAttempt.user_id == user.id, ChallengeAttempt.unit_id == unit.id, ChallengeAttempt.xp_awarded > 0
                )
            )
            xp = 0 if already_awarded else CHALLENGE_XP

        attempt = ChallengeAttempt(
            id=uuid.uuid4(), user_id=user.id, unit_id=unit.id, attempt_id=body.attempt_id,
            attempt_number=(last_number or 0) + 1, correct_count=correct, total_count=total, passed=passed,
            pass_threshold_percent=threshold, xp_awarded=xp, request_hash=fingerprint,
        )
        try:
            db.add(attempt)
            db.flush()

            previous = dict(
                db.execute(
                    select(QuestionAnswer.question_id, func.max(QuestionAnswer.attempt_number))
                    .where(QuestionAnswer.user_id == user.id, QuestionAnswer.question_id.in_(list(by_id)))
                    .group_by(QuestionAnswer.question_id)
                ).all()
            )
            for question, canonical, ok in evaluated:
                db.add(
                    QuestionAnswer(
                        user_id=user.id, question_id=question.id, challenge_attempt_id=attempt.id,
                        attempt_number=(previous.get(question.id) or 0) + 1, answer=canonical, is_correct=ok,
                        xp_awarded=0, request_hash=fingerprint,
                    )
                )

            moment = progress_service.now()
            progress.attempts_count = (progress.attempts_count or 0) + 1
            progress.last_correct, progress.last_total, progress.last_attempt_at = correct, total, moment
            if progress.completed_at is None:
                progress.completed_at = moment
            if passed:
                if progress.passed_at is None:
                    progress.passed_at = moment  # permanent: later failures never clear this
                progress.lesson_checkpoint = None
            else:
                # Reset stale challenge answers on failure while preserving prior learning/practice summary if present.
                existing_cp = progress.lesson_checkpoint if isinstance(progress.lesson_checkpoint, dict) else {}
                progress.lesson_checkpoint = {
                    "step": "challenge",
                    "vocab_index": existing_cp.get("vocab_index", 0),
                    "speak_started": bool(existing_cp.get("speak_started", False)),
                    "speak_index": existing_cp.get("speak_index", 0),
                    "practice": None,
                    "practice_summary": existing_cp.get("practice_summary"),
                    "challenge": {"started": False, "index": 0, "answers": {}},
                }
            progress.checkpoint_version = (progress.checkpoint_version or 0) + 1
            progress.checkpoint_updated_at = moment

            db.commit()
            return _challenge_result(db, user, unit, attempt)
        except IntegrityError:
            db.rollback()
            replay = _challenge_replay(db, user, unit, body, fingerprint)
            if replay is not None:
                return replay
    raise HTTPException(409, "Concurrent submissions conflicted; please retry")
