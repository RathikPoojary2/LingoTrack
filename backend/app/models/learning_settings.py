import uuid
from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Integer, String, Uuid, func, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.language import Language

LEVELS = ("A1", "A2", "B1", "B2", "C1", "C2")
DEFAULT_LEVEL = "A1"
DEFAULT_DAILY_GOAL_XP = 20


class UserLearningSettings(Base):
    """One row per user. A row existing means the user has completed onboarding."""

    __tablename__ = "user_learning_settings"
    __table_args__ = (
        CheckConstraint("interface_language_code <> learning_language_code", name="languages_differ"),
        CheckConstraint("level IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')", name="level_valid"),
        CheckConstraint("daily_goal_xp BETWEEN 10 AND 500", name="daily_goal_xp_valid"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    interface_language_code: Mapped[str] = mapped_column(
        String(10), ForeignKey("languages.code", ondelete="RESTRICT"), nullable=False
    )
    learning_language_code: Mapped[str] = mapped_column(
        String(10), ForeignKey("languages.code", ondelete="RESTRICT"), nullable=False
    )
    level: Mapped[str] = mapped_column(String(2), nullable=False, default=DEFAULT_LEVEL, server_default=DEFAULT_LEVEL)
    # XP the learner aims to earn per UTC day (mvp §8B/§18). Read by the dashboard; changed by Settings later.
    daily_goal_xp: Mapped[int] = mapped_column(
        Integer, nullable=False, default=DEFAULT_DAILY_GOAL_XP, server_default=text(str(DEFAULT_DAILY_GOAL_XP))
    )
    # mvp §18 "Notifications preference". Stored only: no notification is sent by this backend today.
    notifications_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default=text("true"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    interface_language: Mapped[Language] = relationship(foreign_keys=[interface_language_code], lazy="joined")
    learning_language: Mapped[Language] = relationship(foreign_keys=[learning_language_code], lazy="joined")
