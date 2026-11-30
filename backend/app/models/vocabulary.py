import uuid

from sqlalchemy import ForeignKey, Integer, String, Text, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class Vocabulary(Base):
    __tablename__ = "vocabulary"
    __table_args__ = (
        UniqueConstraint("unit_id", "word", name="uq_vocabulary_unit_word"),
        UniqueConstraint("unit_id", "sort_order", name="uq_vocabulary_unit_sort_order"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    unit_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("units.id", ondelete="CASCADE"), nullable=False)
    word: Mapped[str] = mapped_column(String(200), nullable=False)  # in the learning language
    pronunciation: Mapped[str | None] = mapped_column(String(200))
    image_ref: Mapped[str | None] = mapped_column(String(500))
    audio_ref: Mapped[str | None] = mapped_column(String(500))
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False)

    translations: Mapped[list["VocabularyTranslation"]] = relationship(cascade="all, delete-orphan", passive_deletes=True)


class VocabularyTranslation(Base):
    """Meaning of a word in one interface language. Add rows to support more languages."""

    __tablename__ = "vocabulary_translations"

    vocabulary_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("vocabulary.id", ondelete="CASCADE"), primary_key=True
    )
    language_code: Mapped[str] = mapped_column(
        String(10), ForeignKey("languages.code", ondelete="RESTRICT"), primary_key=True
    )
    meaning: Mapped[str] = mapped_column(String(300), nullable=False)


class Sentence(Base):
    __tablename__ = "sentences"
    __table_args__ = (UniqueConstraint("unit_id", "sort_order", name="uq_sentences_unit_sort_order"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    unit_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("units.id", ondelete="CASCADE"), nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)  # in the learning language
    audio_ref: Mapped[str | None] = mapped_column(String(500))
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False)

    translations: Mapped[list["SentenceTranslation"]] = relationship(cascade="all, delete-orphan", passive_deletes=True)


class SentenceTranslation(Base):
    __tablename__ = "sentence_translations"

    sentence_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("sentences.id", ondelete="CASCADE"), primary_key=True)
    language_code: Mapped[str] = mapped_column(
        String(10), ForeignKey("languages.code", ondelete="RESTRICT"), primary_key=True
    )
    translation: Mapped[str] = mapped_column(Text, nullable=False)
