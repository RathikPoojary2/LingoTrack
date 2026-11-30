"""Resend webhook signature verification (Svix scheme).

Resend signs each webhook with three headers: svix-id, svix-timestamp and svix-signature ("v1,<base64 HMAC-SHA256>", possibly
several space-separated for key rotation). The signed content is "<id>.<timestamp>.<raw body>" and the key is the
base64-decoded part of the "whsec_..." secret. A request is accepted only if the signature matches (compared in constant
time) and the timestamp is within five minutes, which also blocks replays of old captures.
"""
import base64
import hashlib
import hmac
import time

TOLERANCE_SECONDS = 300


def verify_signature(secret: str, headers: dict[str, str], body: bytes, now: float | None = None) -> bool:
    msg_id = headers.get("svix-id")
    timestamp = headers.get("svix-timestamp")
    signatures = headers.get("svix-signature")
    if not (msg_id and timestamp and signatures and secret):
        return False
    try:
        if abs((now if now is not None else time.time()) - int(timestamp)) > TOLERANCE_SECONDS:
            return False
        key = base64.b64decode(secret.removeprefix("whsec_"))
    except (ValueError, TypeError):
        return False
    signed = f"{msg_id}.{timestamp}.".encode() + body
    expected = base64.b64encode(hmac.new(key, signed, hashlib.sha256).digest()).decode()
    for part in signatures.split(" "):
        version, _, candidate = part.partition(",")
        if version == "v1" and hmac.compare_digest(candidate, expected):
            return True
    return False
