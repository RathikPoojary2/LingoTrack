import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class GoogleLoginRequest(BaseModel):
    # Anything besides the credential (e.g. a "role" field) is rejected with 422.
    model_config = ConfigDict(extra="forbid")

    credential: str = Field(
        min_length=1,
        max_length=4096,
        description="Google ID token (JWT) from Google Identity Services.",
    )


class NativeRefreshRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    refresh_token: str = Field(min_length=16, max_length=256)


class NativeLogoutRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    refresh_token: str | None = Field(default=None, min_length=16, max_length=256)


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


class NativeAuthResponse(BaseModel):
    """Bearer + rotating refresh session response for native mobile clients (Android Keystore storage)."""

    model_config = ConfigDict(from_attributes=True)

    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    refresh_token: str
    refresh_expires_in: int
    user: UserProfile
