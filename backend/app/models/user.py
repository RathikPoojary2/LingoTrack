import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, String, Uuid, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

ROLE_LEARNER = "learner"
ROLE_ADMIN = "admin"
STATUS_ACTIVE = "active"
STATUS_DISABLED = "disabled"


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("role IN ('learner', 'admin')", name="role_valid"),
        CheckConstraint("status IN ('active', 'disabled')", name="status_valid"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # Google's stable subject ID: the identity key. Email can change, so it is not unique.
    google_sub: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    email: Mapped[str] = mapped_column(String(320), nullable=False, index=True)
    picture_url: Mapped[str | None] = mapped_column(String(2048))
    role: Mapped[str] = mapped_column(String(20), nullable=False, default=ROLE_LEARNER, server_default=ROLE_LEARNER)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default=STATUS_ACTIVE, server_default=STATUS_ACTIVE)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    last_active_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    # Loaded together with the user so responses can report onboarding status without extra queries.
    learning_settings: Mapped["UserLearningSettings | None"] = relationship(  # noqa: F821
        lazy="joined", uselist=False, cascade="all, delete-orphan", passive_deletes=True
    )

    @property
    def onboarding_completed(self) -> bool:
        return self.learning_settings is not None
