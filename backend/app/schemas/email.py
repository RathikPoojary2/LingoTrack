import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class EmailPreferencesOut(BaseModel):
    achievements: bool            # on by default; false once the learner switches it off
    reminders: bool               # on by default; false once the learner switches it off
    decided: bool                 # the learner has made an explicit choice (a preference row exists)
    unsubscribed: bool            # "stop all learning emails" was chosen (from an email link or here)
    notifications_enabled: bool   # the existing master Notifications switch on the Settings page


class EmailPreferencesIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    achievements: bool | None = Field(default=None, strict=True)
    reminders: bool | None = Field(default=None, strict=True)


class UnsubscribeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=10, max_length=200)


class UnsubscribeOut(BaseModel):
    unsubscribed: bool


class WebhookOut(BaseModel):
    status: str


class AdminTemplate(BaseModel):
    name: str
    event_type: str
    category: str
    active: bool


class AdminProvider(BaseModel):
    name: str            # "resend" or "disabled"
    configured: bool     # a key is present and the provider is switched on (the key itself is never returned)
    sender: str | None   # the From address (not a secret)
    webhook_secret_set: bool
    confirms_delivery: bool  # False for SMTP: it can say "accepted" but never "delivered" or "bounced"
    app_base_url: str


class AdminDelivery(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    event_type: str
    template: str
    category: str
    user_id: uuid.UUID | None
    recipient: str       # masked, for example j***@example.com
    status: str
    attempts: int
    subject: str | None
    last_error: str | None
    provider_message_id: str | None
    created_at: datetime
    updated_at: datetime
    accepted_at: datetime | None
    delivered_at: datetime | None
    next_attempt_at: datetime | None


class AdminEmailOverview(BaseModel):
    provider: AdminProvider
    totals: dict[str, int]
    total: int
    templates: list[AdminTemplate]
    recent: list[AdminDelivery]
    suppressed_addresses: int


class AdminDeliveryPage(BaseModel):
    items: list[AdminDelivery]
    total: int


class AdminPreview(BaseModel):
    template: str
    sample: bool
    subject: str
    html: str
    text: str
