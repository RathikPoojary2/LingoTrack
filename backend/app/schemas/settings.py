from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.language import LanguageBrief
from app.schemas.onboarding import Level

MIN_DAILY_GOAL_XP = 10
MAX_DAILY_GOAL_XP = 500


class AccountInfo(BaseModel):
    """Google account information shown on the Settings page (mvp section 18). Never tokens or the Google subject id."""

    name: str
    email: str
    picture_url: str | None


class SettingsOut(BaseModel):
    account: AccountInfo
    interface_language: LanguageBrief
    learning_language: LanguageBrief
    level: Level
    daily_goal_xp: int
    notifications_enabled: bool


class PreferencesUpdate(BaseModel):
    """Preferences a learner may change here. Languages and level change through PUT /onboarding/languages."""

    model_config = ConfigDict(extra="forbid")

    daily_goal_xp: int | None = Field(default=None, ge=MIN_DAILY_GOAL_XP, le=MAX_DAILY_GOAL_XP, strict=True)
    notifications_enabled: bool | None = Field(default=None, strict=True)

    @model_validator(mode="after")
    def _at_least_one(self):
        if self.daily_goal_xp is None and self.notifications_enabled is None:
            raise ValueError("send at least one preference to change")
        return self
