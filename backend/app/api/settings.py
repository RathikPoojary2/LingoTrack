from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_onboarded_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.settings import AccountInfo, PreferencesUpdate, SettingsOut

# Settings page (mvp section 18). Languages and level are changed with PUT /onboarding/languages (same-language rule
# enforced there; existing course progress is kept). Logout is POST /auth/logout.
router = APIRouter(prefix="/settings", tags=["settings"])


def _out(user: User) -> SettingsOut:
    s = user.learning_settings
    return SettingsOut(
        account=AccountInfo(name=user.name, email=user.email, picture_url=user.picture_url),
        interface_language=s.interface_language, learning_language=s.learning_language, level=s.level,
        daily_goal_xp=s.daily_goal_xp, notifications_enabled=s.notifications_enabled,
    )


@router.get("", response_model=SettingsOut, summary="Your settings")
def get_settings_page(user: User = Depends(get_onboarded_user)):
    return _out(user)


@router.put("/preferences", response_model=SettingsOut, summary="Change daily goal and/or notification preference")
def update_preferences(body: PreferencesUpdate, user: User = Depends(get_onboarded_user), db: Session = Depends(get_db)):
    settings = user.learning_settings
    if body.daily_goal_xp is not None:
        settings.daily_goal_xp = body.daily_goal_xp
    if body.notifications_enabled is not None:
        settings.notifications_enabled = body.notifications_enabled
    db.commit()
    db.refresh(user)
    return _out(user)
