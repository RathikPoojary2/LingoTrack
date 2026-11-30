import json
import logging

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.schemas.email import UnsubscribeIn, UnsubscribeOut, WebhookOut
from app.services import email_service
from app.services.email_tokens import read_unsubscribe_token
from app.services.email_webhooks import verify_signature

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/email", tags=["email"])

MAX_WEBHOOK_BYTES = 256 * 1024


def _unsubscribe(db: Session, settings: Settings, token: str) -> UnsubscribeOut:
    parsed = read_unsubscribe_token(token, settings)
    # One generic answer for a forged token and for an unknown user: nothing about accounts is revealed.
    if parsed is None or not email_service.unsubscribe_all(db, parsed[0]):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This unsubscribe link is not valid.")
    return UnsubscribeOut(unsubscribed=True)


@router.post("/unsubscribe", response_model=UnsubscribeOut, summary="Stop all learning emails (signed link from an email)")
def unsubscribe_from_page(body: UnsubscribeIn, db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    """Used by the React unsubscribe page after the person presses the button (a link alone never changes anything)."""
    return _unsubscribe(db, settings, body.token)


@router.post("/unsubscribe-one-click", response_model=UnsubscribeOut, summary="RFC 8058 one-click unsubscribe")
def unsubscribe_one_click(t: str, db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    """Target of the List-Unsubscribe header: mail clients POST here without a session when someone presses Unsubscribe."""
    return _unsubscribe(db, settings, t)


@router.post("/webhooks/resend", response_model=WebhookOut, summary="Resend delivery events (signature verified)")
async def resend_webhook(request: Request, db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    secret = settings.resend_webhook_secret.get_secret_value() if settings.resend_webhook_secret else ""
    body = await request.body()
    if len(body) > MAX_WEBHOOK_BYTES:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "Payload too large")
    headers = {k: request.headers.get(k, "") for k in ("svix-id", "svix-timestamp", "svix-signature")}
    if not secret or not verify_signature(secret, headers, body):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid signature")
    try:
        event = json.loads(body)
        event_type = str(event["type"])
        data = event.get("data") or {}
        message_id = data.get("email_id")
        bounce_kind = (data.get("bounce") or {}).get("type")
    except (ValueError, KeyError, TypeError, AttributeError):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Malformed event") from None
    outcome = email_service.apply_provider_event(db, headers["svix-id"], event_type, str(message_id) if message_id else None, bounce_kind)
    logger.info("Resend webhook %s processed: %s", event_type, outcome)
    return WebhookOut(status=outcome)
