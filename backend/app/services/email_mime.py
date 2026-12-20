"""Shared RFC 2822 MIME builder and secret-scrubbing helpers for email providers."""
from email.message import EmailMessage
from email.utils import formatdate, make_msgid, parseaddr

from app.services.email_provider import OutgoingEmail, PermanentEmailError


def scrub_secrets(text: str, secrets: tuple[str, ...]) -> str:
    """Remove secret strings and collapse whitespace for safe short error reporting."""
    for secret in secrets:
        if secret:
            text = text.replace(secret, "***")
    return " ".join(text.split())[:140]


def build_mime_message(sender: str, reply_to: str | None, email: OutgoingEmail) -> EmailMessage:
    """Construct a multipart/alternative RFC 2822 message supporting plain-text, HTML and inline cid images."""
    message = EmailMessage()
    try:
        message["From"] = sender
        message["To"] = email.to
        message["Subject"] = email.subject
        message["Date"] = formatdate(localtime=False)
        domain = parseaddr(sender)[1].rpartition("@")[2] or "localhost"
        message["Message-ID"] = make_msgid(idstring=email.idempotency_key.replace(" ", "-"), domain=domain)
        if reply_to:
            message["Reply-To"] = reply_to
        for name, value in email.headers.items():
            message[name] = value
    except ValueError:  # header injection (line break / control chars) is rejected by email.message
        raise PermanentEmailError("the message has an invalid header and was not sent") from None
    message.set_content(email.text)                    # text/plain first ...
    message.add_alternative(email.html, subtype="html")  # ... then text/html: multipart/alternative
    for cid, data in email.inline_images.items():
        message.get_body(("html",)).add_related(data, "image", "png", cid=f"<{cid}>", disposition="inline", filename="lumo.png")
    return message
