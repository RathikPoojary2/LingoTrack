"""Signed unsubscribe tokens and the unsubscribe/preferences URLs that go into nonessential emails.

A token only lets its holder switch off nonessential email for one user: it carries the user id and a scope, signed with
an HMAC key derived from JWT_SECRET (so it cannot be forged or edited, and it is unrelated to the session cookie). There
is no tracking id in it and no click is recorded. It does not expire, because an unsubscribe link in an old email must keep
working.
"""
import base64
import hashlib
import hmac
import uuid

from app.core.config import Settings

SCOPE_NONESSENTIAL = "nonessential"


def _key(settings: Settings) -> bytes:
    return hashlib.sha256(b"lingotrack.email.unsubscribe.v1:" + settings.jwt_secret.get_secret_value().encode()).digest()


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def make_unsubscribe_token(user_id: uuid.UUID, settings: Settings, scope: str = SCOPE_NONESSENTIAL) -> str:
    body = f"{user_id.hex}.{scope}"
    mac = hmac.new(_key(settings), body.encode(), hashlib.sha256).digest()[:18]
    return f"{body}.{_b64(mac)}"


def read_unsubscribe_token(token: str, settings: Settings) -> tuple[uuid.UUID, str] | None:
    """The (user id, scope) of a valid token, otherwise None. Compared in constant time."""
    try:
        user_hex, scope, mac = token.split(".")
        expected = _b64(hmac.new(_key(settings), f"{user_hex}.{scope}".encode(), hashlib.sha256).digest()[:18])
        if not hmac.compare_digest(mac, expected) or scope != SCOPE_NONESSENTIAL:
            return None
        return uuid.UUID(hex=user_hex), scope
    except (ValueError, TypeError):
        return None


def app_url(settings: Settings, path: str) -> str:
    """An absolute link built only from the validated APP_BASE_URL and a fixed path (never from user input)."""
    return f"{settings.app_base_url}{path}"


def unsubscribe_page_url(user_id: uuid.UUID, settings: Settings) -> str:
    return app_url(settings, f"/unsubscribe?t={make_unsubscribe_token(user_id, settings)}")


def unsubscribe_post_url(user_id: uuid.UUID, settings: Settings) -> str:
    """RFC 8058 one-click endpoint, served by the API under the same /api prefix the React app uses."""
    return app_url(settings, f"/api/email/unsubscribe-one-click?t={make_unsubscribe_token(user_id, settings)}")
