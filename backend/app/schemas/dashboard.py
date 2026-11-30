import uuid
from datetime import date

from pydantic import BaseModel

from app.schemas.achievements import AchievementsBlock
from app.schemas.onboarding import Level
from app.schemas.language import LanguageBrief


class Welcome(BaseModel):
    name: str
    picture_url: str | None
    interface_language: LanguageBrief
    learning_language: LanguageBrief
    level: Level


class Streak(BaseModel):
    current: int
    longest: int
    # Qualifying activity today (correct practice answer or submitted challenge), independent of XP earned.
    active_today: bool
    last_active_date: date | None


class DailyGoal(BaseModel):
    target_xp: int
    earned_today_xp: int
    met: bool


class CourseProgressSummary(BaseModel):
    units_completed: int
    units_total: int
    percent: int


class Stats(BaseModel):
    xp_total: int
    streak: Streak
    daily_goal: DailyGoal
    course_progress: CourseProgressSummary


class ContinueLearning(BaseModel):
    unit_id: uuid.UUID
    unit_title: str
    section_title: str
    status: str
    section_units_completed: int
    section_units_total: int
    section_percent: int


class PathPreviewItem(BaseModel):
    unit_id: uuid.UUID
    title: str
    section_title: str
    status: str
    is_locked: bool


class RevisionBlock(BaseModel):
    # Words that are due for revision AND have a practice question to ask (mvp §8E). Derived from stored answers.
    due_count: int
    needs_review_count: int


class DashboardOut(BaseModel):
    as_of_date: date
    welcome: Welcome
    stats: Stats
    continue_learning: ContinueLearning | None
    path_preview: list[PathPreviewItem]
    revision: RevisionBlock
    achievements: AchievementsBlock
