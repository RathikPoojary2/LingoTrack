"""Gmail API email provider over HTTPS using OAuth 2.0 refresh tokens (`gmail.send` scope).

Security & privacy:
  * Client ID, client secret, refresh token, and short-lived OAuth access tokens exist only in memory, never in database rows,
    exception messages, logs, or API responses (`__repr__` hides them, exceptions use `from None`, server phrases are scrubbed).
  * OAuth access tokens are cached safely behind a lock and refreshed automatically before expiry, or on an HTTP 401 once.
  * Expired/revoked OAuth refresh tokens (`invalid_grant`, `invalid_client`, `unauthorized_client`) fail permanently rather than
    spinning retry queues; transient network errors, 429 rate limits, and 5xx outages trigger the existing retry backoff.
"""
import base64
import threading
import time

import requests

from app.services.email_mime import build_mime_message, scrub_secrets
from app.services.email_provider import (
    DailyQuotaExceededError, OutgoingEmail, PermanentEmailError, SendResult, TemporaryEmailError,
)

GMAIL_TOKEN_URL = "https://oauth2.googleapis.com/token"
GMAIL_SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send"
ALLOWED_SCOPES = (GMAIL_SEND_SCOPE, "https://mail.google.com/")
DEFAULT_TIMEOUT = 15.0
TOKEN_EXPIRY_BUFFER_S = 60.0

_PERMANENT_OAUTH_ERRORS = frozenset({"invalid_grant", "invalid_client", "unauthorized_client", "unsupported_grant_type"})
_DAILY_QUOTA_REASONS = frozenset({"dailyLimitExceeded", "quotaExceeded"})
_RATE_LIMIT_REASONS = frozenset({"rateLimitExceeded", "userRateLimitExceeded", "concurrentQuotaExceeded"})


def _parse_retry_after(header_value: str | None) -> int | None:
    if not header_value:
        return None
    raw = header_value.strip()
    if raw.isdigit():
        return max(1, min(int(raw), 86400))
    return None


def _extract_gmail_error(response: requests.Response, secrets: tuple[str, ...]) -> tuple[str, str]:
    """Return `(reason_code, clean_summary)` from a Gmail API error payload without leaking secrets."""
    reason = ""
    message = ""
    try:
        payload = response.json()
    except ValueError:
        payload = None

    if isinstance(payload, dict):
        err = payload.get("error")
        if isinstance(err, dict):
            errors = err.get("errors")
            if isinstance(errors, list) and errors and isinstance(errors[0], dict):
                reason = str(errors[0].get("reason") or "")
            message = str(err.get("message") or "")
        elif isinstance(err, str):
            reason = err
            message = str(payload.get("error_description") or "")

    summary = scrub_secrets(f"{reason}: {message}" if reason and message else (message or reason), secrets)
    return reason, summary


class GmailApiProvider:
    name = "gmail_api"

    def __init__(
        self,
        client_id: str,
        client_secret: str,
        refresh_token: str,
        sender: str,
        reply_to: str | None = None,
        timeout: float = DEFAULT_TIMEOUT,
        token_url: str = GMAIL_TOKEN_URL,
        send_url: str = GMAIL_SEND_URL,
    ):
        self._client_id = client_id
        self._client_secret = client_secret
        self._refresh_token = refresh_token
        self._sender = sender
        self._reply_to = reply_to
        self._timeout = timeout
        self._token_url = token_url
        self._send_url = send_url

        self._token_lock = threading.Lock()
        self._access_token: str | None = None
        self._token_expires_at: float = 0.0

    def __repr__(self) -> str:
        return f"GmailApiProvider(sender={self._sender!r}, client_id=<hidden>, refresh_token=<hidden>)"

    def _secrets(self) -> tuple[str, ...]:
        items = [self._client_id, self._client_secret, self._refresh_token]
        if self._access_token:
            items.append(self._access_token)
        return tuple(items)

    def _invalidate_token(self, expected_token: str | None = None) -> None:
        with self._token_lock:
            if expected_token is None or self._access_token == expected_token:
                self._access_token = None
                self._token_expires_at = 0.0

    def get_access_token(self, *, force_refresh: bool = False) -> str:
        """Return a valid OAuth access token, refreshing via Google OAuth2 when missing or near expiry."""
        with self._token_lock:
            now = time.monotonic()
            if not force_refresh and self._access_token and now < self._token_expires_at:
                return self._access_token

            try:
                response = requests.post(
                    self._token_url,
                    data={
                        "client_id": self._client_id,
                        "client_secret": self._client_secret,
                        "refresh_token": self._refresh_token,
                        "grant_type": "refresh_token",
                    },
                    timeout=self._timeout,
                )
            except requests.RequestException:
                raise TemporaryEmailError("Gmail OAuth token endpoint could not be reached") from None

            if response.status_code != 200:
                reason, summary = _extract_gmail_error(response, self._secrets())
                suffix = f" ({summary})" if summary else ""
                if reason in _PERMANENT_OAUTH_ERRORS:
                    self._access_token = None
                    self._token_expires_at = 0.0
                    raise PermanentEmailError(f"Gmail OAuth credentials are expired, revoked, or invalid{suffix}")
                if response.status_code == 429 or response.status_code >= 500:
                    raise TemporaryEmailError(
                        f"Gmail OAuth token service temporarily unavailable (HTTP {response.status_code}{suffix})",
                        retry_after=_parse_retry_after(response.headers.get("Retry-After")),
                    )
                raise PermanentEmailError(f"Gmail OAuth token request failed (HTTP {response.status_code}{suffix})")

            try:
                data = response.json()
                access_token = str(data["access_token"]).strip()
            except (ValueError, KeyError, TypeError):
                raise TemporaryEmailError("Gmail OAuth token response did not include an access token") from None

            if not access_token:
                raise TemporaryEmailError("Gmail OAuth token response returned an empty access token")

            scope_str = str(data.get("scope") or "").strip()
            if scope_str and not any(allowed in scope_str.split() for allowed in ALLOWED_SCOPES):
                raise PermanentEmailError("Gmail OAuth token does not grant the gmail.send scope")

            try:
                expires_in = int(data.get("expires_in", 3600))
            except (ValueError, TypeError):
                expires_in = 3600
            buffer_s = min(TOKEN_EXPIRY_BUFFER_S, max(0.0, expires_in * 0.25))
            self._access_token = access_token
            self._token_expires_at = time.monotonic() + max(1.0, expires_in - buffer_s)
            return access_token

    def _post_message(self, raw_message: str, access_token: str) -> requests.Response:
        try:
            return requests.post(
                self._send_url,
                json={"raw": raw_message},
                headers={
                    "Authorization": f"Bearer {access_token}",
                    "Content-Type": "application/json",
                },
                timeout=self._timeout,
            )
        except requests.RequestException:
            raise TemporaryEmailError("Gmail API could not be reached (network or timeout)") from None

    def send(self, email: OutgoingEmail) -> SendResult:
        message = build_mime_message(self._sender, self._reply_to, email)
        raw_message = base64.urlsafe_b64encode(message.as_bytes()).decode("ascii")

        token = self.get_access_token()
        response = self._post_message(raw_message, token)

        # If a cached token expired prematurely or was invalidated server-side, refresh once before failing
        if response.status_code == 401:
            self._invalidate_token(expected_token=token)
            token = self.get_access_token(force_refresh=True)
            response = self._post_message(raw_message, token)

        status = response.status_code
        if status in (200, 201, 202):
            message_id = ""
            try:
                message_id = str(response.json().get("id") or "")
            except (ValueError, AttributeError, TypeError):
                message_id = ""
            if not message_id:
                # HTTP 2xx already accepted the message for delivery; avoid retrying and creating a duplicate email.
                message_id = f"gmail-accepted-{email.idempotency_key[:40]}"
            return SendResult(self.name, message_id[:100])

        secrets = self._secrets() + (token,)
        reason, summary = _extract_gmail_error(response, secrets)
        retry_after = _parse_retry_after(response.headers.get("Retry-After"))
        detail = f" (HTTP {status}: {summary})" if summary else f" (HTTP {status})"

        if status == 401:
            self._invalidate_token(expected_token=token)
            raise PermanentEmailError(f"Gmail API authentication failed{detail}")

        if status == 403:
            if reason in _DAILY_QUOTA_REASONS or "daily" in summary.lower():
                raise DailyQuotaExceededError(f"Gmail API daily quota exceeded{detail}", retry_after=retry_after)
            if reason in _RATE_LIMIT_REASONS or "rate limit" in summary.lower():
                raise TemporaryEmailError(f"Gmail API rate limit reached{detail}", retry_after=retry_after)
            raise PermanentEmailError(f"Gmail API rejected the request{detail}")

        if status == 429 or status >= 500:
            raise TemporaryEmailError(f"Gmail API temporarily unavailable or rate limiting{detail}", retry_after=retry_after)

        raise PermanentEmailError(f"Gmail API rejected the email{detail}")
