from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_onboarded_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.dashboard import DashboardOut
from app.services import dashboard

# Read-only and always about the signed-in learner; no user id is accepted.
router = APIRouter(tags=["dashboard"])


@router.get("/dashboard", response_model=DashboardOut, summary="Your dashboard (XP, streak, daily goal, progress, next units)")
def get_dashboard(user: User = Depends(get_onboarded_user), db: Session = Depends(get_db)):
    return dashboard.get_dashboard(db, user)
