from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_onboarded_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.revision import RevisionOut
from app.services import revision

# Read-only and always about the signed-in learner. Answer the returned questions with POST /questions/{id}/answer.
router = APIRouter(tags=["revision"])


@router.get("/revision", response_model=RevisionOut, summary="Words to revise and practice questions for them")
def get_revision(
    limit: int = Query(default=revision.DEFAULT_LIMIT, ge=1, le=revision.MAX_LIMIT),
    user: User = Depends(get_onboarded_user),
    db: Session = Depends(get_db),
):
    return revision.get_revision(db, user, limit)
