from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.language import LanguageBrief

Level = Literal["A1", "A2", "B1", "B2", "C1", "C2"]
LANGUAGE_CODE_PATTERN = r"^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?$"


def _normalize_code(value):
    # Runs before the pattern check, so " EN " becomes "en". Non-strings fall through to normal validation.
    return value.strip().lower() if isinstance(value, str) else value


class OnboardingRequest(BaseModel):
    """Only these fields are accepted. Anything else (user id, role, ...) is rejected with 422."""

    model_config = ConfigDict(extra="forbid")

    interface_language: str = Field(pattern=LANGUAGE_CODE_PATTERN, description="Language code the app is shown in, e.g. 'en'.")
    learning_language: str = Field(pattern=LANGUAGE_CODE_PATTERN, description="Language code to learn, e.g. 'de'.")
    level: Level = Field(default="A1", description="CEFR level. Beginner (A1) is the recommended default.")

    _normalize = field_validator("interface_language", "learning_language", mode="before")(_normalize_code)


class LanguagesUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    interface_language: str = Field(pattern=LANGUAGE_CODE_PATTERN)
    learning_language: str = Field(pattern=LANGUAGE_CODE_PATTERN)
    level: Level | None = Field(default=None, description="Optional. Omit to keep the current level.")

    _normalize = field_validator("interface_language", "learning_language", mode="before")(_normalize_code)


class LearningSettingsOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    interface_language: LanguageBrief
    learning_language: LanguageBrief
    level: Level
    created_at: datetime
    updated_at: datetime


class OnboardingStatus(BaseModel):
    onboarding_completed: bool
    # Null until onboarding is completed.
    settings: LearningSettingsOut | None
    recommended_level: Level = "A1"
