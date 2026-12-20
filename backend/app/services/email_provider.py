"""Email provider abstraction. Resend is the one real implementation (a single HTTPS call, no extra dependency).

Why Resend: the stack has no mail infrastructure, Resend needs only an API key plus a verified sending domain, sends over
plain HTTPS (no SMTP or SDK), supports an Idempotency-Key header, and signs webhooks (Svix scheme) for delivered / bounced /
complained events. Amazon SES would need AWS credentials and an SDK; the Protocol below keeps that a small swap later.

Error policy: every failure becomes TemporaryEmailError (try again) or PermanentEmailError (do not). The original exception is
dropped (`from None`) because HTTP library messages can contain request details; the API key is never logged or returned.
"""
from dataclasses import dataclass, field
from typing import Protocol

import requests

from app.core.config import Settings

RESEND_URL = "https://api.resend.com/emails"
TIMEOUT_SECONDS = 15.0


class TemporaryEmailError(Exception):
    """Worth retrying: timeout, rate limit, provider outage."""

    def __init__(self, message: str = "", *, retry_after: int | None = None):
        super().__init__(message)
        self.retry_after = retry_after


class DailyQuotaExceededError(TemporaryEmailError):
    """The provider's daily sending cap has been reached; defer cleanly until the next daily window."""


class PermanentEmailError(Exception):
    """Retrying cannot help: rejected recipient, bad sender, bad credentials, invalid request."""


class RecipientRejectedError(PermanentEmailError):
    """The provider/server refused this address for good (for example 550 user unknown): the address is then suppressed."""


@dataclass(frozen=True)
class OutgoingEmail:
    to: str
    subject: str
    html: str
    text: str
    idempotency_key: str
    headers: dict[str, str] = field(default_factory=dict)
    tags: dict[str, str] = field(default_factory=dict)
    inline_images: dict[str, bytes] = field(default_factory=dict)  # Content-ID -> PNG bytes, shown in the HTML as cid:<id> (SMTP only)


@dataclass(frozen=True)
class SendResult:
    provider: str
    message_id: str  # proof the provider ACCEPTED the message, not that it reached an inbox


class EmailProvider(Protocol):
    name: str

    def send(self, email: OutgoingEmail) -> SendResult: ...


class ResendProvider:
    name = "resend"

    def __init__(self, api_key: str, sender: str, reply_to: str | None = None, timeout: float = TIMEOUT_SECONDS):
        self._api_key, self._sender, self._reply_to, self._timeout = api_key, sender, reply_to, timeout

    def send(self, email: OutgoingEmail) -> SendResult:
        body = {
            "from": self._sender, "to": [email.to], "subject": email.subject, "html": email.html, "text": email.text,
            "headers": email.headers,
            "tags": [{"name": k, "value": v} for k, v in email.tags.items()],
        }
        if self._reply_to:
            body["reply_to"] = self._reply_to
        try:
            response = requests.post(
                RESEND_URL, json=body, timeout=self._timeout,
                headers={"Authorization": f"Bearer {self._api_key}", "Idempotency-Key": email.idempotency_key},
            )
        except requests.RequestException:
            raise TemporaryEmailError("the email provider could not be reached (network or timeout)") from None
        status = response.status_code
        if status == 200:
            try:
                message_id = str(response.json()["id"])
            except (ValueError, KeyError, TypeError):
                raise TemporaryEmailError("the provider answered without a message id") from None
            return SendResult(self.name, message_id)
        reason = ""
        try:
            error = response.json()
            reason = f": {str(error.get('name') or error.get('message') or '')[:120]}"
        except ValueError:
            pass
        if status == 429 or status >= 500 or status == 409:  # 409: an identical request is still being processed
            raise TemporaryEmailError(f"the provider is unavailable or rate limiting (HTTP {status}{reason})")
        raise PermanentEmailError(f"the provider rejected the email (HTTP {status}{reason})")


class MockProvider:
    """Records what would be sent; used by tests and local development. It never touches the network."""

    name = "mock"

    def __init__(self, fail_with: Exception | None = None, failures: int = 0):
        self.sent: list[OutgoingEmail] = []
        self._fail_with, self._failures = fail_with, failures

    def send(self, email: OutgoingEmail) -> SendResult:
        if self._fail_with is not None and self._failures != 0:
            self._failures -= 1
            raise self._fail_with
        self.sent.append(email)
        return SendResult(self.name, f"mock-{len(self.sent)}")


# Only providers with signed webhooks can ever report "delivered", "bounced" or "complained".
CONFIRMS_DELIVERY = {"resend": True, "smtp": False}


def build_provider(settings: Settings) -> EmailProvider | None:
    """None when email is disabled or not fully configured (the service then records events as skipped)."""
    if settings.email_provider == "smtp":
        user = (settings.smtp_username or "").strip()
        password = settings.smtp_password.get_secret_value() if settings.smtp_password else ""
        if not (user and password):
            return None
        from app.services.email_smtp import SmtpProvider  # local import: email_smtp builds on the error types above

        return SmtpProvider(
            settings.smtp_host, settings.smtp_port, user, password, settings.email_from, settings.email_reply_to,
            float(settings.smtp_timeout_seconds),
        )
    if settings.email_provider == "gmail_api":
        client_id = (settings.gmail_client_id or "").strip()
        client_secret = settings.gmail_client_secret.get_secret_value().strip() if settings.gmail_client_secret else ""
        refresh_token = settings.gmail_refresh_token.get_secret_value().strip() if settings.gmail_refresh_token else ""
        sender = (settings.gmail_sender_email or "").strip()
        if not (client_id and client_secret and refresh_token and sender):
            return None
        from app.services.email_gmail import GmailApiProvider  # local import: email_gmail builds on error types above

        return GmailApiProvider(
            client_id=client_id,
            client_secret=client_secret,
            refresh_token=refresh_token,
            sender=sender,
            reply_to=settings.email_reply_to,
            timeout=float(settings.gmail_timeout_seconds),
        )
    if settings.email_provider != "resend":
        return None
    key = settings.resend_api_key.get_secret_value().strip() if settings.resend_api_key else ""
    if not key:
        return None
    return ResendProvider(key, settings.email_from, settings.email_reply_to)
