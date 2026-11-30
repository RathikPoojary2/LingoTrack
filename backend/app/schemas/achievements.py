from datetime import datetime

from pydantic import BaseModel


class AchievementItem(BaseModel):
    code: str
    name: str
    description: str
    icon: str | None
    earned: bool
    earned_at: datetime | None
    current: int       # the learner's value for this achievement's metric
    threshold: int
    percent: int       # progress toward the threshold, 0..100


class AchievementList(BaseModel):
    earned_count: int
    total_count: int
    achievements: list[AchievementItem]


class RecentAchievement(BaseModel):
    code: str
    name: str
    icon: str | None
    earned_at: datetime


class NextAchievement(BaseModel):
    code: str
    name: str
    icon: str | None
    current: int
    threshold: int
    percent: int


class AchievementsBlock(BaseModel):
    """Dashboard section (mvp section 8G): recently earned badges and progress toward the next one."""

    earned_count: int
    total_count: int
    recent: list[RecentAchievement]
    next: NextAchievement | None
