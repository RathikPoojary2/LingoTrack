"""Typed email events. Each one maps to exactly one template, one category and a stable idempotency key.

Only events that exist in the application are defined here:
  user.registered                 a user row was created by the first Google sign-in
  learning.milestone_reached      an achievement was newly awarded
  learning.course_completed       every unit of a published course in the learner's language is completed
  learning.streak_milestone_reached  the current practice streak reached a configured length
  learning.inactive               scheduled: no practice for the configured number of days

Not implemented on purpose: user.email_verification_required (Google sign-in only accepts addresses Google reports as
verified, so there is nothing to verify) and account-security events (there are no passwords, no email change and no MFA).
"""
import uuid
from datetime import date
from typing import ClassVar

from pydantic import BaseModel, ConfigDict, Field

from app.models.email import CATEGORY_ACHIEVEMENT, CATEGORY_REMINDER, CATEGORY_TRANSACTIONAL


class _Event(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    event_type: ClassVar[str]
    template: ClassVar[str]
    category: ClassVar[str]

    user_id: uuid.UUID

    def idempotency_key(self) -> str:
        raise NotImplementedError

    def payload(self) -> dict:
        """The template data (JSON-safe, no secrets, no tokens). The recipient's address is never part of it."""
        return self.model_dump(mode="json", exclude={"user_id"})


class UserRegistered(_Event):
    event_type = "user.registered"
    template = "welcome"
    category = CATEGORY_TRANSACTIONAL

    def idempotency_key(self) -> str:
        return f"{self.event_type}:{self.user_id}"


class AchievementEarned(_Event):
    event_type = "learning.milestone_reached"
    template = "achievement_milestone"
    category = CATEGORY_ACHIEVEMENT

    code: str = Field(min_length=1, max_length=60)
    name: str = Field(min_length=1, max_length=100)
    description: str = Field(min_length=1, max_length=500)
    icon: str | None = Field(default=None, max_length=100)
    earned_count: int = Field(ge=1)
    total_count: int = Field(ge=1)
    xp_total: int = Field(ge=0)

    def idempotency_key(self) -> str:
        return f"{self.event_type}:{self.user_id}:{self.code}"


class CourseCompleted(_Event):
    event_type = "learning.course_completed"
    template = "course_completed"
    category = CATEGORY_ACHIEVEMENT

    course_id: uuid.UUID
    course_title: str = Field(min_length=1, max_length=200)
    language_name: str = Field(min_length=1, max_length=100)
    level: str = Field(min_length=1, max_length=2)
    units_completed: int = Field(ge=1)
    xp_total: int = Field(ge=0)

    def idempotency_key(self) -> str:
        return f"{self.event_type}:{self.user_id}:{self.course_id}"


class StreakMilestone(_Event):
    event_type = "learning.streak_milestone_reached"
    template = "streak_milestone"
    category = CATEGORY_ACHIEVEMENT

    days: int = Field(ge=2)
    streak_start: date
    xp_total: int = Field(ge=0)

    def idempotency_key(self) -> str:
        # The start date makes a brand-new streak of the same length later a different event.
        return f"{self.event_type}:{self.user_id}:{self.days}:{self.streak_start.isoformat()}"


class LearnerInactive(_Event):
    event_type = "learning.inactive"
    template = "inactivity_reminder"
    category = CATEGORY_REMINDER

    days_inactive: int = Field(ge=1)
    last_active_on: date
    xp_total: int = Field(ge=0)
    longest_streak: int = Field(ge=0)
    language_name: str = Field(min_length=1, max_length=100)

    def idempotency_key(self) -> str:
        # One reminder per stretch of inactivity: the same last-active date can never be reminded twice.
        return f"{self.event_type}:{self.user_id}:{self.last_active_on.isoformat()}"


Event = UserRegistered | AchievementEarned | CourseCompleted | StreakMilestone | LearnerInactive

TEMPLATES: dict[str, dict[str, str]] = {
    cls.template: {"event_type": cls.event_type, "category": cls.category}
    for cls in (UserRegistered, AchievementEarned, CourseCompleted, StreakMilestone, LearnerInactive)
}
