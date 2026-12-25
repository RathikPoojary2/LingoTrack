import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_onboarded_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.progress import (
    AnswerRequest,
    AnswerResult,
    ChallengeRequest,
    ChallengeResult,
    CheckpointSaveRequest,
    CheckpointStateOut,
    CheckpointSyncOut,
    ProgressOut,
    UnitProgressItem,
    VocabularyPage,
)
from app.services import achievements, content, progress, submissions

# Every route acts on the signed-in learner only. No user id is accepted anywhere; scores, correctness,
# pass status and lock state are computed on the server and can never be set by a client.
router = APIRouter(tags=["progress"])


@router.post("/units/{unit_id}/start", response_model=UnitProgressItem, summary="Start a unit (idempotent)")
def start_unit(unit_id: uuid.UUID, user: User = Depends(get_onboarded_user), db: Session = Depends(get_db)):
    """Creates the learner's progress row and records the unit's vocabulary as encountered. 403 if locked."""
    unit = content.visible_unit(db, user, unit_id)
    result = progress.start_unit(db, user, unit)
    achievements.evaluate_safely(db, user)
    return result


@router.post("/questions/{question_id}/answer", response_model=AnswerResult, summary="Answer a practice question")
def answer_question(
    question_id: uuid.UUID,
    body: AnswerRequest,
    user: User = Depends(get_onboarded_user),
    db: Session = Depends(get_db),
):
    """Practice questions only (unlimited retries). Retrying with the same submission_id is safe."""
    result = submissions.submit_practice_answer(db, user, question_id, body)
    achievements.evaluate_safely(db, user)  # best effort; never affects the answer
    return result


@router.post("/units/{unit_id}/challenge", response_model=ChallengeResult, summary="Submit the unit challenge")
def submit_challenge(
    unit_id: uuid.UUID,
    body: ChallengeRequest,
    user: User = Depends(get_onboarded_user),
    db: Session = Depends(get_db),
):
    """One batch with an answer for every published challenge question. Retrying with the same attempt_id is safe."""
    result = submissions.submit_challenge(db, user, unit_id, body)
    achievements.evaluate_safely(db, user)
    return result


@router.post("/units/{unit_id}/complete", response_model=UnitProgressItem, summary="Complete a unit without a challenge")
def complete_unit(unit_id: uuid.UUID, user: User = Depends(get_onboarded_user), db: Session = Depends(get_db)):
    unit = content.visible_unit(db, user, unit_id)
    result = progress.complete_unit(db, user, unit)
    achievements.evaluate_safely(db, user)
    return result


@router.get("/units/{unit_id}/checkpoint", response_model=CheckpointStateOut, summary="Get the saved lesson checkpoint for a unit")
def get_unit_checkpoint(unit_id: uuid.UUID, user: User = Depends(get_onboarded_user), db: Session = Depends(get_db)):
    unit = content.visible_unit(db, user, unit_id)
    return progress.get_lesson_checkpoint(db, user, unit)


@router.put("/units/{unit_id}/checkpoint", response_model=CheckpointSyncOut, summary="Save the lesson checkpoint with optimistic version check")
def save_unit_checkpoint(
    unit_id: uuid.UUID,
    body: CheckpointSaveRequest,
    user: User = Depends(get_onboarded_user),
    db: Session = Depends(get_db),
):
    unit = content.visible_unit(db, user, unit_id)
    return progress.save_lesson_checkpoint(db, user, unit, body)


@router.delete("/units/{unit_id}/checkpoint", response_model=CheckpointSyncOut, summary="Clear the lesson checkpoint (Restart Lesson)")
def reset_unit_checkpoint(
    unit_id: uuid.UUID,
    base_version: int = Query(..., ge=0),
    user: User = Depends(get_onboarded_user),
    db: Session = Depends(get_db),
):
    unit = content.visible_unit(db, user, unit_id)
    return progress.reset_lesson_checkpoint(db, user, unit, base_version=base_version)


@router.get("/progress", response_model=ProgressOut, summary="Your progress through the course path")
def get_progress(
    course_id: uuid.UUID | None = None,
    user: User = Depends(get_onboarded_user),
    db: Session = Depends(get_db),
):
    return progress.get_progress(db, user, course_id)


@router.get("/vocabulary", response_model=VocabularyPage, summary="Vocabulary you have encountered")
def list_vocabulary(
    q: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    status: Literal["mastered", "learning", "needs_review"] | None = Query(default=None),
    user: User = Depends(get_onboarded_user),
    db: Session = Depends(get_db),
):
    return progress.list_vocabulary(db, user, q, limit, offset, status)
