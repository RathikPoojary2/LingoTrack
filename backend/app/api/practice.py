from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_onboarded_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.practice import PracticeIndex, PracticeSet
from app.services import practice
from app.services.speaking_provider import SpeakingProvider, get_speaking_provider

# Read-only and always about the signed-in learner. Answer the returned questions with POST /questions/{id}/answer.
router = APIRouter(tags=["practice"])


@router.get(
    "/practice", response_model=PracticeIndex, response_model_exclude_none=True,
    summary="Practice categories and how many exercises each has",
)
def get_practice_index(
    user: User = Depends(get_onboarded_user),
    db: Session = Depends(get_db),
    speaking_provider: SpeakingProvider | None = Depends(get_speaking_provider),
):
    return practice.get_index(db, user, speaking_available=speaking_provider is not None)


@router.get("/practice/{category}", response_model=PracticeSet, summary="Practice exercises for one category")
def get_practice_set(
    category: str,
    limit: int = Query(default=practice.DEFAULT_LIMIT, ge=1, le=practice.MAX_LIMIT),
    user: User = Depends(get_onboarded_user),
    db: Session = Depends(get_db),
):
    return practice.get_set(db, user, category, limit)
