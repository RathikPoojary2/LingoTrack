from collections.abc import Callable
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_google_verifier
from app.core.config import Settings, get_settings
from app.core.security import create_access_token
from app.db.session import get_db
from app.models.user import ROLE_LEARNER, STATUS_ACTIVE, User
from app.schemas.auth import GoogleLoginRequest, UserProfile
from app.services import email_triggers
from app.services.google_auth import (
    GoogleIdentity,
    GoogleVerificationUnavailable,
    InvalidGoogleCredential,
)

router = APIRouter(prefix="/auth", tags=["auth"])


def _upsert_user(db: Session, identity: GoogleIdentity) -> tuple[User, bool]:
    """Find the user by verified Google subject ID (never by email) or create a learner. Returns (user, created)."""
    now = datetime.now(timezone.utc)
    user = db.scalar(select(User).where(User.google_sub == identity.sub))
    if user is None:
        user = User(
            google_sub=identity.sub,
            name=identity.name,
            email=identity.email,
            picture_url=identity.picture,
            role=ROLE_LEARNER,  # always learner; admin is never granted at sign-in
            status=STATUS_ACTIVE,
            last_active_at=now,
        )
        db.add(user)
        try:
            db.commit()
        except IntegrityError:
            # A concurrent first login created the same google_sub; use that row.
            db.rollback()
            user = db.scalar(select(User).where(User.google_sub == identity.sub))
            if user is None:
                raise
        else:
            db.refresh(user)
            return user, True

    user.name = identity.name
    user.email = identity.email
    user.picture_url = identity.picture
    user.last_active_at = now
    db.commit()
    db.refresh(user)
    return user, False


@router.post("/google", response_model=UserProfile, summary="Sign in with a Google ID token")
def google_login(
    body: GoogleLoginRequest,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    verify: Callable[[str], GoogleIdentity] = Depends(get_google_verifier),
) -> User:
    try:
        identity = verify(body.credential)
    except InvalidGoogleCredential:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid Google credential")
    except GoogleVerificationUnavailable:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Google verification temporarily unavailable")

    user, created = _upsert_user(db, identity)
    if user.status != STATUS_ACTIVE:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Account disabled")
    if created:
        # The account row is committed. Recording the welcome email is best effort and never delays or fails sign-in.
        email_triggers.on_user_registered(db, user)

    response.set_cookie(
        key=settings.session_cookie_name,
        value=create_access_token(user.id, settings),
        max_age=settings.access_token_expire_minutes * 60,
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        path="/",
    )
    return user


@router.get("/me", response_model=UserProfile, summary="Current authenticated user")
def read_me(user: User = Depends(get_current_user)) -> User:
    return user


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT, summary="Clear the session cookie")
def logout(response: Response, settings: Settings = Depends(get_settings)) -> None:
    response.delete_cookie(
        key=settings.session_cookie_name,
        path="/",
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
    )
