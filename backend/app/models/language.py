from sqlalchemy import Boolean, CheckConstraint, Integer, String, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class Language(Base):
    """A language LingoTrack supports, as an interface language, a learning language, or both."""

    __tablename__ = "languages"
    __table_args__ = (
        CheckConstraint(
            "NOT is_interface_language OR interface_sentence IS NOT NULL",
            name="interface_sentence_required",
        ),
        CheckConstraint("text_direction IN ('ltr', 'rtl')", name="text_direction_valid"),
    )

    code: Mapped[str] = mapped_column(String(10), primary_key=True)  # e.g. "en", "de"
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    native_name: Mapped[str] = mapped_column(String(100), nullable=False)
    flag: Mapped[str | None] = mapped_column(String(16))
    locale: Mapped[str | None] = mapped_column(String(16))  # BCP-47, e.g. "kn-IN"
    text_direction: Mapped[str] = mapped_column(String(3), nullable=False, server_default=text("'ltr'"))  # "ltr" or "rtl" (Urdu, Arabic)
    # The "I speak ..." sentence shown in onboarding step 1, written in the language itself.
    interface_sentence: Mapped[str | None] = mapped_column(String(200))
    is_interface_language: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    is_learning_language: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))
