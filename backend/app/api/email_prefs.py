from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_onboarded_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.email import EmailPreferencesIn, EmailPreferencesOut
from app.services import email_service

router = APIRouter(prefix="/settings", tags=["settings"])


def _out(db: Session, user: User) -> EmailPreferencesOut:
    pref = email_service.preferences_for(db, user.id)
    return EmailPreferencesOut(
        achievements=pref.achievements if pref else True,  # learning emails are on by default
        reminders=pref.reminders if pref else True,
        decided=pref is not None,
        unsubscribed=bool(pref and pref.unsubscribed_at),
        notifications_enabled=user.learning_settings.notifications_enabled,
    )


@router.get("/email-preferences", response_model=EmailPreferencesOut, summary="Which learning emails you receive")
def get_email_preferences(user: User = Depends(get_onboarded_user), db: Session = Depends(get_db)):
    return _out(db, user)


@router.put("/email-preferences", response_model=EmailPreferencesOut, summary="Choose achievement and reminder emails")
def update_email_preferences(body: EmailPreferencesIn, user: User = Depends(get_onboarded_user), db: Session = Depends(get_db)):
    """Learning emails are on by default and can be switched off here. The one-time welcome email is an account message."""
    email_service.set_preferences(db, user, body.achievements, body.reminders)
    return _out(db, user)
