from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_onboarded_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.achievements import AchievementList
from app.services import achievements

router = APIRouter(tags=["achievements"])


@router.get("/achievements", response_model=AchievementList, summary="Your achievements and progress toward the rest")
def list_achievements(user: User = Depends(get_onboarded_user), db: Session = Depends(get_db)):
    """Awards anything newly reached first (idempotent: an achievement is never awarded twice), then lists all."""
    achievements.evaluate_safely(db, user)
    return achievements.list_for_user(db, user)
