import hashlib
import hmac
import secrets
import uuid
from datetime import datetime, timedelta, timezone

import jwt

from app.core.config import Settings

ALGORITHM = "HS256"


def create_access_token(
    user_id: uuid.UUID,
    settings: Settings,
    *,
    expires_minutes: int | None = None,
    session_id: uuid.UUID | None = None,
) -> str:
    """Session token carrying only user ID (and optional refresh session ID). Role/status always come from PostgreSQL."""
    now = datetime.now(timezone.utc)
    ttl_minutes = expires_minutes if expires_minutes is not None else settings.access_token_expire_minutes
    claims: dict[str, object] = {
        "sub": str(user_id),
        "iat": now,
        "exp": now + timedelta(minutes=ttl_minutes),
    }
    if session_id is not None:
        claims["sid"] = str(session_id)
    return jwt.encode(claims, settings.jwt_secret.get_secret_value(), algorithm=ALGORITHM)


def extract_bearer_token(authorization: str | None) -> str | None:
    """Parse an HTTP `Authorization: Bearer <token>` header without exposing or logging tokens."""
    if not authorization:
        return None
    parts = authorization.strip().split(None, 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    token = parts[1].strip()
    if not token or any(ch.isspace() for ch in token):
        return None
    return token


def decode_access_token_claims(token: str, settings: Settings) -> tuple[uuid.UUID, uuid.UUID | None] | None:
    """Return `(user_id, session_id)` for a valid, unexpired JWT, or `None`."""
    try:
        claims = jwt.decode(
            token,
            settings.jwt_secret.get_secret_value(),
            algorithms=[ALGORITHM],  # pinned: rejects "none" and other algorithms
            options={"require": ["exp", "iat", "sub"]},
        )
        user_id = uuid.UUID(claims["sub"])
        raw_sid = claims.get("sid")
        sid = uuid.UUID(raw_sid) if raw_sid is not None else None
        return user_id, sid
    except (jwt.PyJWTError, ValueError, TypeError):
        return None


def decode_access_token(token: str, settings: Settings) -> uuid.UUID | None:
    """Return the user ID for a valid, unexpired token, otherwise None."""
    decoded = decode_access_token_claims(token, settings)
    return decoded[0] if decoded is not None else None


def generate_refresh_token() -> str:
    """High-entropy opaque refresh secret (never stored in plaintext on the server)."""
    return secrets.token_urlsafe(48)


def hash_refresh_token(raw_token: str, settings: Settings) -> str:
    """HMAC-SHA256 digest of a refresh token, keyed by JWT_SECRET."""
    secret = settings.jwt_secret.get_secret_value().encode("utf-8")
    return hmac.new(secret, raw_token.encode("utf-8"), hashlib.sha256).hexdigest()
