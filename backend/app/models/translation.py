from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String, Text, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class TranslationCache(Base):
    """Cached interface-text translations (English source -> one interface language). Global, non-personal UI text.

    Keyed by the language and the SHA-256 of the English source text, so changed English text gets a new row and
    identical strings share one. `origin` lets a human-reviewed row ('manual') be protected from machine output.
    """

    __tablename__ = "translation_cache"
    __table_args__ = (
        CheckConstraint("origin IN ('machine', 'manual')", name="origin_valid"),
        CheckConstraint("language_code <> 'en'", name="not_source_language"),
    )

    language_code: Mapped[str] = mapped_column(
        String(10), ForeignKey("languages.code", ondelete="CASCADE"), primary_key=True
    )
    source_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    source_text: Mapped[str] = mapped_column(Text, nullable=False)
    translated_text: Mapped[str] = mapped_column(Text, nullable=False)
    origin: Mapped[str] = mapped_column(String(10), nullable=False, default="machine", server_default=text("'machine'"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
