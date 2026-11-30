import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_onboarded_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.history import EpisodeDetail, EpisodeLibrary, ProgressIn, ProgressOut
from app.services import history_episodes

# There is deliberately no language parameter anywhere in this router: the subject is always the authenticated learner's
# own learning language, read from the database on the server.
router = APIRouter(prefix="/history", tags=["history"])


@router.get("/episodes", response_model=EpisodeLibrary, summary="Published history episodes for your learning language")
def list_episodes(user: User = Depends(get_onboarded_user), db: Session = Depends(get_db)):
    return history_episodes.library(db, user)


@router.get("/episodes/{episode_id}", response_model=EpisodeDetail, summary="One episode with scenes, subtitles and sources")
def get_episode(episode_id: uuid.UUID, user: User = Depends(get_onboarded_user), db: Session = Depends(get_db)):
    return history_episodes.detail(db, user, episode_id)


@router.put(
    "/episodes/{episode_id}/progress", response_model=ProgressOut,
    summary="Save viewing progress (never affects XP, streaks or achievements)",
)
def save_progress(
    episode_id: uuid.UUID, body: ProgressIn, user: User = Depends(get_onboarded_user), db: Session = Depends(get_db)
):
    return history_episodes.save_progress(db, user, episode_id, body)
