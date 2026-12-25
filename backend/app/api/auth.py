from collections.abc import Callable
from datetime import datetime, timezone

from fastapi import APIRouter, Body, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_google_verifier
from app.core.config import Settings, get_settings
from app.core.security import create_access_token, decode_access_token_claims, extract_bearer_token
from app.db.session import get_db
from app.models.user import ROLE_LEARNER, STATUS_ACTIVE, User
from app.schemas.auth import (
    GoogleLoginRequest,
    NativeAuthResponse,
    NativeLogoutRequest,
    NativeRefreshRequest,
    UserProfile,
)
from app.services import auth_sessions, email_triggers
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


def _authenticate_google_token(
    body: GoogleLoginRequest,
    db: Session,
    verify: Callable[[str], GoogleIdentity],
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
    return user


@router.post("/google", response_model=UserProfile, summary="Sign in with a Google ID token")
def google_login(
    body: GoogleLoginRequest,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    verify: Callable[[str], GoogleIdentity] = Depends(get_google_verifier),
) -> User:
    user = _authenticate_google_token(body, db, verify)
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


@router.post("/google/native", response_model=NativeAuthResponse, summary="Sign in with a Google ID token from native Android")
def google_native_login(
    body: GoogleLoginRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    verify: Callable[[str], GoogleIdentity] = Depends(get_google_verifier),
) -> NativeAuthResponse:
    user = _authenticate_google_token(body, db, verify)
    return auth_sessions.issue_native_session(db, user, settings)


@router.post("/native/refresh", response_model=NativeAuthResponse, summary="Rotate a native refresh token for a fresh access token")
def native_refresh(
    body: NativeRefreshRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> NativeAuthResponse:
    return auth_sessions.rotate_refresh_session(db, body.refresh_token, settings)


@router.get("/me", response_model=UserProfile, summary="Current authenticated user")
def read_me(user: User = Depends(get_current_user)) -> User:
    return user


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT, summary="Clear the session cookie and revoke native refresh sessions")
def logout(
    request: Request,
    response: Response,
    body: NativeLogoutRequest | None = Body(default=None),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> None:
    bearer = extract_bearer_token(request.headers.get("Authorization"))
    session_id = None
    if bearer:
        decoded = decode_access_token_claims(bearer, settings)
        if decoded is not None:
            session_id = decoded[1]
    auth_sessions.revoke_from_logout(
        db,
        settings,
        session_id=session_id,
        raw_refresh_token=body.refresh_token if body else None,
    )
    response.delete_cookie(
        key=settings.session_cookie_name,
        path="/",
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
    )
