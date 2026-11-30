from collections.abc import Callable

from fastapi import Cookie, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.security import decode_access_token
from app.db.session import get_db
from app.models.user import ROLE_ADMIN, STATUS_ACTIVE, User
from app.services.google_auth import GoogleIdentity, verify_google_id_token


def get_google_verifier() -> Callable[[str], GoogleIdentity]:
    # A dependency so tests can swap in a fake verifier.
    return verify_google_id_token


def get_current_user(
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> User:
    """Authenticate the request from the session cookie. Role/status come from the database."""
    token = request.cookies.get(settings.session_cookie_name)
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Not authenticated",
    )
    if not token:
        raise unauthorized
    user_id = decode_access_token(token, settings)
    if user_id is None:
        raise unauthorized
    user = db.get(User, user_id)
    if user is None:
        raise unauthorized
    if user.status != STATUS_ACTIVE:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account disabled")
    return user


def get_onboarded_user(user: User = Depends(get_current_user)) -> User:
    """Like get_current_user, but the user must have chosen their languages (content depends on them)."""
    if not user.onboarding_completed:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Onboarding required")
    return user


def require_admin(user: User = Depends(get_current_user)) -> User:
    """Server-side role check for every /admin route. The role always comes from the database, never from the token."""
    if user.role != ROLE_ADMIN:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin access required")
    return user
