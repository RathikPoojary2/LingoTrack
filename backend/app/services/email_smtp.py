"""SMTP email provider (built for Gmail: smtp.gmail.com:587 with STARTTLS and an app password).

Security, in the order the code does it:
  1. connect to the configured host, then EHLO;
  2. STARTTLS with ssl.create_default_context(): the server certificate chain AND host name are verified, and the connection
     is refused if the server does not offer STARTTLS. Credentials are never sent before TLS is up;
  3. only then authenticate (smtplib negotiates the strongest mechanism the server offers) and send.

The password lives only in this object. It is never logged, never put in an error message and never written to the outbox:
errors are reduced to an SMTP status code plus a short server phrase, with the username and password scrubbed from it.

What a success means: the SMTP server ACCEPTED the message for relay (status "accepted"). SMTP gives no delivery receipt and
this adapter does not read bounce messages from the mailbox, so it can never confirm "delivered", "bounced" or "complained".
Those statuses exist only for providers with signed webhooks (Resend). One consequence: an address that does not exist is
normally accepted by Gmail and bounces later, out of our sight.

Duplicates: SMTP has no idempotency key. The Message-ID is derived from the delivery id, so a resend of the same row carries
the same Message-ID, but if a connection dies AFTER the server received the message the outcome is unknown and a retry can
deliver it twice. Those cases are reported as such in the error text (at-least-once delivery, by design).
"""
import smtplib
import socket
import ssl
from email.message import EmailMessage
from email.utils import formatdate, make_msgid, parseaddr

from app.services.email_provider import (
    OutgoingEmail, PermanentEmailError, RecipientRejectedError, SendResult, TemporaryEmailError,
)

DEFAULT_TIMEOUT = 20.0
QUOTA_MARKERS = ("5.4.5", "quota", "rate limit", "too many", "daily user sending")


def _scrub(text: str, secrets: tuple[str, ...]) -> str:
    for secret in secrets:
        if secret:
            text = text.replace(secret, "***")
    return " ".join(text.split())[:140]


def _phrase(response: bytes | str | None) -> str:
    if isinstance(response, bytes):
        return response.decode("utf-8", "replace")
    return str(response or "")


class SmtpProvider:
    name = "smtp"

    def __init__(
        self, host: str, port: int, username: str, password: str, sender: str, reply_to: str | None = None,
        timeout: float = DEFAULT_TIMEOUT,
    ):
        self._host, self._port, self._username, self._password = host, port, username, password
        self._sender, self._reply_to, self._timeout = sender, reply_to, timeout

    def __repr__(self) -> str:  # never show credentials, even in a debugger or a log of this object
        return f"SmtpProvider(host={self._host!r}, port={self._port}, username=<hidden>, password=<hidden>)"

    # ------------------------------------------------------------------ message
    def _message(self, email: OutgoingEmail) -> EmailMessage:
        message = EmailMessage()
        try:
            message["From"] = self._sender
            message["To"] = email.to
            message["Subject"] = email.subject
            message["Date"] = formatdate(localtime=False)
            domain = parseaddr(self._sender)[1].rpartition("@")[2] or "localhost"
            message["Message-ID"] = make_msgid(idstring=email.idempotency_key.replace(" ", "-"), domain=domain)
            if self._reply_to:
                message["Reply-To"] = self._reply_to
            for name, value in email.headers.items():
                message[name] = value
        except ValueError:  # a header value containing a line break (injection attempt) is rejected by the email package
            raise PermanentEmailError("the message has an invalid header and was not sent") from None
        message.set_content(email.text)                    # text/plain first ...
        message.add_alternative(email.html, subtype="html")  # ... then text/html: a multipart/alternative message
        for cid, data in email.inline_images.items():       # images the HTML shows as cid:<id> travel inside the message
            message.get_body(("html",)).add_related(data, "image", "png", cid=f"<{cid}>", disposition="inline", filename="lumo.png")
        return message

    # ------------------------------------------------------------------ sending
    def send(self, email: OutgoingEmail) -> SendResult:
        message = self._message(email)
        secrets = (self._password, self._username)
        stage = "connect"
        try:
            with smtplib.SMTP(self._host, self._port, timeout=self._timeout) as smtp:
                smtp.ehlo()
                stage = "tls"
                smtp.starttls(context=ssl.create_default_context())  # verifies the certificate chain and host name
                smtp.ehlo()
                stage = "auth"
                smtp.login(self._username, self._password)
                stage = "data"  # from here on the server may have received the message even if we see an error
                smtp.send_message(message)
        except smtplib.SMTPNotSupportedError:
            raise PermanentEmailError("the SMTP server does not offer STARTTLS or authentication; nothing was sent") from None
        except ssl.SSLCertVerificationError:
            raise PermanentEmailError("the SMTP server's TLS certificate could not be verified; nothing was sent") from None
        except smtplib.SMTPRecipientsRefused as exc:
            codes = [code for code, _ in exc.recipients.values()]
            if codes and all(500 <= c < 600 for c in codes) and not any(m in _phrase(next(iter(exc.recipients.values()))[1]).lower() for m in QUOTA_MARKERS):
                raise RecipientRejectedError(f"the SMTP server refused the recipient (SMTP {codes[0]})") from None
            raise TemporaryEmailError(f"the SMTP server temporarily refused the recipient (SMTP {codes[0] if codes else '?'})") from None
        except smtplib.SMTPResponseException as exc:  # SMTPAuthenticationError, SMTPSenderRefused, SMTPDataError, SMTPConnectError ...
            code, phrase = exc.smtp_code, _scrub(_phrase(exc.smtp_error), secrets)
            where = {"auth": "authentication", "tls": "TLS setup", "connect": "connection"}.get(stage, "sending")
            detail = f"SMTP {where} failed ({code}: {phrase})"
            if stage == "auth" and 500 <= code < 600:
                raise PermanentEmailError(f"SMTP authentication failed ({code}); check SMTP_USERNAME and the app password") from None
            if code // 100 == 4 or any(m in phrase.lower() for m in QUOTA_MARKERS):
                raise TemporaryEmailError(detail) from None
            raise PermanentEmailError(detail) from None
        except (socket.timeout, TimeoutError, smtplib.SMTPServerDisconnected, ConnectionError) as exc:
            unknown = " (the server may already have accepted the message, so a retry could send it twice)" if stage == "data" else ""
            raise TemporaryEmailError(f"SMTP connection problem during {stage}: {type(exc).__name__}{unknown}") from None
        except ssl.SSLError as exc:
            raise TemporaryEmailError(f"SMTP TLS error ({type(exc).__name__})") from None
        except OSError as exc:  # DNS failure, network unreachable, refused connection
            raise TemporaryEmailError(f"SMTP server could not be reached ({type(exc).__name__})") from None
        except smtplib.SMTPException as exc:
            raise TemporaryEmailError(f"SMTP error ({type(exc).__name__})") from None
        return SendResult(self.name, str(message["Message-ID"]).strip("<>")[:100])
