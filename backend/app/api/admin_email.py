import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.models.email import STATUSES, EmailDelivery, EmailSuppression
from app.schemas.email import AdminDelivery, AdminDeliveryPage, AdminEmailOverview, AdminPreview, AdminProvider, AdminTemplate
from app.services import email_service, email_templates
from app.services.email_events import TEMPLATES
from app.services.email_provider import CONFIRMS_DELIVERY, build_provider
from app.services.email_tokens import unsubscribe_page_url

# Every route here is admin only (the dependency is on the router). No route returns a provider key, a webhook secret, an
# unsubscribe token or a full recipient address.
router = APIRouter(prefix="/admin/email", tags=["admin"], dependencies=[Depends(require_admin)])


def mask_address(address: str) -> str:
    local, _, domain = address.partition("@")
    return f"{local[:1]}***@{domain}" if domain else "***"


def _delivery(row: EmailDelivery) -> AdminDelivery:
    return AdminDelivery(
        id=row.id, event_type=row.event_type, template=row.template, category=row.category, user_id=row.user_id,
        recipient=mask_address(row.recipient_email), status=row.status, attempts=row.attempts, subject=row.subject,
        last_error=row.last_error, provider_message_id=row.provider_message_id, created_at=row.created_at,
        updated_at=row.updated_at, accepted_at=row.accepted_at, delivered_at=row.delivered_at, next_attempt_at=row.next_attempt_at,
    )


@router.get("/overview", response_model=AdminEmailOverview, summary="Provider state, delivery totals, templates, recent sends")
def overview(db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    totals = email_service.totals_by_status(db)
    recent = db.scalars(select(EmailDelivery).order_by(EmailDelivery.created_at.desc()).limit(15))
    disabled = settings.disabled_templates
    return AdminEmailOverview(
        provider=AdminProvider(
            name=settings.email_provider, configured=build_provider(settings) is not None, sender=settings.effective_email_sender,
            webhook_secret_set=bool(settings.resend_webhook_secret and settings.resend_webhook_secret.get_secret_value()),
            app_base_url=settings.app_base_url, confirms_delivery=CONFIRMS_DELIVERY.get(settings.email_provider, False),
        ),
        totals=totals, total=sum(totals.values()),
        templates=[AdminTemplate(name=n, event_type=m["event_type"], category=m["category"], active=n not in disabled) for n, m in TEMPLATES.items()],
        recent=[_delivery(r) for r in recent],
        suppressed_addresses=db.scalar(select(func.count()).select_from(EmailSuppression)) or 0,
    )


@router.get("/deliveries", response_model=AdminDeliveryPage, summary="Send attempts, newest first")
def deliveries(
    status_filter: str | None = Query(default=None, alias="status"), template: str | None = None,
    limit: int = Query(default=25, ge=1, le=100), offset: int = Query(default=0, ge=0), db: Session = Depends(get_db),
):
    if status_filter is not None and status_filter not in STATUSES:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Unknown status")
    stmt = select(EmailDelivery)
    if status_filter:
        stmt = stmt.where(EmailDelivery.status == status_filter)
    if template:
        stmt = stmt.where(EmailDelivery.template == template)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(EmailDelivery.created_at.desc()).limit(limit).offset(offset))
    return AdminDeliveryPage(items=[_delivery(r) for r in rows], total=total)


@router.post("/deliveries/{delivery_id}/retry", response_model=AdminDelivery, summary="Re-queue a failed send the provider never accepted")
def retry(delivery_id: uuid.UUID, db: Session = Depends(get_db)):
    row = db.get(EmailDelivery, delivery_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Delivery not found")
    retried = email_service.retry_failed(db, delivery_id)
    if retried is None:
        # accepted, delivered, queued or already sent: re-sending could duplicate the email, so it is refused
        raise HTTPException(status.HTTP_409_CONFLICT, "Only a failed send that the provider never accepted can be retried.")
    return _delivery(retried)


@router.get("/templates/{name}/preview", response_model=AdminPreview, summary="Render a template with clearly labelled sample data")
def preview(name: str, settings: Settings = Depends(get_settings)):
    if name not in email_templates.SAMPLE_PAYLOADS:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown template")
    import uuid as _uuid

    category = TEMPLATES[name]["category"]
    unsubscribe = unsubscribe_page_url(_uuid.UUID(int=0), settings) if category != "transactional" else None
    rendered = email_templates.render(name, email_templates.SAMPLE_PAYLOADS[name], settings, unsubscribe_url=unsubscribe, sample=True)
    return AdminPreview(template=name, sample=True, subject=rendered.subject, html=rendered.html, text=rendered.text)
