import uuid
from datetime import datetime, timedelta, timezone

import jwt

from app.core.config import Settings

ALGORITHM = "HS256"


def create_access_token(user_id: uuid.UUID, settings: Settings) -> str:
    """Session token carrying only the user ID. Role and status are always read from the database."""
    now = datetime.now(timezone.utc)
    claims = {
        "sub": str(user_id),
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_expire_minutes),
    }
    return jwt.encode(claims, settings.jwt_secret.get_secret_value(), algorithm=ALGORITHM)


def decode_access_token(token: str, settings: Settings) -> uuid.UUID | None:
    """Return the user ID for a valid, unexpired token, otherwise None."""
    try:
        claims = jwt.decode(
            token,
            settings.jwt_secret.get_secret_value(),
            algorithms=[ALGORITHM],  # pinned: rejects "none" and other algorithms
            options={"require": ["exp", "iat", "sub"]},
        )
        return uuid.UUID(claims["sub"])
    except (jwt.PyJWTError, ValueError):
        return None
