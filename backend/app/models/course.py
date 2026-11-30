import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint, Uuid, func, text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.language import Language

DEFAULT_PASS_THRESHOLD_PERCENT = 70


class Course(Base):
    __tablename__ = "courses"
    __table_args__ = (
        CheckConstraint("level IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')", name="level_valid"),
        Index("ix_courses_language_code_is_published", "language_code", "is_published"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    slug: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    language_code: Mapped[str] = mapped_column(String(10), ForeignKey("languages.code", ondelete="RESTRICT"), nullable=False)
    level: Mapped[str] = mapped_column(String(2), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    is_published: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    language: Mapped[Language] = relationship(lazy="joined")
    sections: Mapped[list["Section"]] = relationship(
        back_populates="course", order_by="Section.sort_order", cascade="all, delete-orphan", passive_deletes=True
    )


class Section(Base):
    __tablename__ = "sections"
    __table_args__ = (
        UniqueConstraint("course_id", "slug", name="uq_sections_course_slug"),
        UniqueConstraint("course_id", "sort_order", name="uq_sections_course_sort_order"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    course_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("courses.id", ondelete="CASCADE"), nullable=False)
    slug: Mapped[str] = mapped_column(String(100), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    goal: Mapped[str | None] = mapped_column(Text)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False)
    is_published: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))

    course: Mapped[Course] = relationship(back_populates="sections")
    units: Mapped[list["Unit"]] = relationship(
        back_populates="section", order_by="Unit.sort_order", cascade="all, delete-orphan", passive_deletes=True
    )


class Unit(Base):
    __tablename__ = "units"
    __table_args__ = (
        UniqueConstraint("section_id", "slug", name="uq_units_section_slug"),
        UniqueConstraint("section_id", "sort_order", name="uq_units_section_sort_order"),
        CheckConstraint("pass_threshold_percent BETWEEN 1 AND 100", name="pass_threshold_valid"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    section_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("sections.id", ondelete="CASCADE"), nullable=False)
    slug: Mapped[str] = mapped_column(String(100), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    goal: Mapped[str | None] = mapped_column(Text)
    intro: Mapped[str | None] = mapped_column(Text)
    illustration_ref: Mapped[str | None] = mapped_column(String(500))
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False)
    pass_threshold_percent: Mapped[int] = mapped_column(
        Integer, nullable=False, default=DEFAULT_PASS_THRESHOLD_PERCENT, server_default=text(str(DEFAULT_PASS_THRESHOLD_PERCENT))
    )
    is_published: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))

    section: Mapped[Section] = relationship(back_populates="units")
