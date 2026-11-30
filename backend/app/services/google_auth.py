from dataclasses import dataclass

from google.auth import exceptions as google_exceptions
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token

from app.core.config import get_settings


class InvalidGoogleCredential(Exception):
    """The credential failed verification (signature, issuer, audience, expiry, or claims)."""


class GoogleVerificationUnavailable(Exception):
    """Google's signing keys could not be fetched, so the credential could not be checked."""


@dataclass(frozen=True)
class GoogleIdentity:
    sub: str
    email: str
    name: str
    picture: str | None


def verify_google_id_token(credential: str) -> GoogleIdentity:
    """Verify a Google ID token server-side and return the trusted identity.

    google-auth checks the RS256 signature against Google's published keys, the issuer
    (accounts.google.com), the expiry, and that the audience equals our client ID.
    Never log `credential`.
    """
    try:
        claims = id_token.verify_oauth2_token(
            credential,
            google_requests.Request(),
            audience=get_settings().google_client_id,
        )
    except google_exceptions.TransportError as exc:
        raise GoogleVerificationUnavailable() from exc
    except (ValueError, google_exceptions.GoogleAuthError) as exc:
        # ValueError: bad signature / audience / expiry / malformed token.
        # GoogleAuthError: wrong issuer. (TransportError, a subclass, is handled above.)
        raise InvalidGoogleCredential() from exc

    sub = claims.get("sub")
    email = claims.get("email")
    if not sub or not email or claims.get("email_verified") is not True:
        raise InvalidGoogleCredential()

    return GoogleIdentity(
        sub=str(sub),
        email=str(email),
        name=str(claims.get("name") or email),
        picture=claims.get("picture"),
    )
