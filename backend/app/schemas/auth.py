import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class GoogleLoginRequest(BaseModel):
    # Anything besides the credential (e.g. a "role" field) is rejected with 422.
    model_config = ConfigDict(extra="forbid")

    credential: str = Field(
        min_length=1,
        max_length=4096,
        description="Google ID token (JWT) from Google Identity Services.",
    )


class UserProfile(BaseModel):
    """Public profile. Never includes google_sub, tokens, or other internals."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    email: str
    picture_url: str | None
    role: str
    # False -> send the user to onboarding; True -> send them to the dashboard.
    onboarding_completed: bool
    created_at: datetime
    last_active_at: datetime
