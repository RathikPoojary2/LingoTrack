"""Language History (cinematic documentary) data: source documents, retrievable chunks, episodes, scenes, progress.

Every row that holds historical content carries its learning-language code, so retrieval and playback are filtered by
language in the query itself and one language's history can never be assembled from another's.
"""
import uuid
from datetime import datetime

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    JSON, Boolean, CheckConstraint, DateTime, Float, ForeignKey, Index, Integer, String, Text,
    UniqueConstraint, Uuid, func, text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

EMBEDDING_DIMENSIONS = 768
# pgvector on PostgreSQL; plain JSON elsewhere (the SQLite test database).
EmbeddingType = Vector(EMBEDDING_DIMENSIONS).with_variant(JSON(), "sqlite")

SOURCE_DRAFT, SOURCE_APPROVED, SOURCE_REJECTED = "draft", "approved", "rejected"
SOURCE_STATUSES = (SOURCE_DRAFT, SOURCE_APPROVED, SOURCE_REJECTED)

EPISODE_DRAFT, EPISODE_IN_REVIEW, EPISODE_PUBLISHED, EPISODE_REJECTED, EPISODE_UNPUBLISHED = (
    "draft", "in_review", "published", "rejected", "unpublished",
)
EPISODE_STATUSES = (EPISODE_DRAFT, EPISODE_IN_REVIEW, EPISODE_PUBLISHED, EPISODE_REJECTED, EPISODE_UNPUBLISHED)

RUN_RUNNING, RUN_SUCCEEDED, RUN_FAILED = "running", "succeeded", "failed"


def _in_list(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


class HistorySource(Base):
    """A reviewed reference document (link + excerpt, never a whole copyrighted work) about one language's history."""

    __tablename__ = "history_sources"
    __table_args__ = (
        CheckConstraint(_in_list("status", SOURCE_STATUSES), name="status_valid"),
        UniqueConstraint("language_code", "source_url", name="uq_history_sources_language_url"),
        Index("ix_history_sources_language_status", "language_code", "status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    language_code: Mapped[str] = mapped_column(String(10), ForeignKey("languages.code", ondelete="RESTRICT"), nullable=False)
    era: Mapped[str] = mapped_column(String(60), nullable=False)
    topic: Mapped[str] = mapped_column(String(120), nullable=False)
    document_title: Mapped[str] = mapped_column(String(200), nullable=False)
    source_title: Mapped[str] = mapped_column(String(300), nullable=False)
    source_url: Mapped[str] = mapped_column(String(2048), nullable=False)
    source_type: Mapped[str] = mapped_column(String(40), nullable=False)  # academic, museum, library, reference, ...
    license: Mapped[str | None] = mapped_column(String(200))
    content_language: Mapped[str] = mapped_column(String(10), nullable=False, default="en", server_default="en")
    content_text: Mapped[str] = mapped_column(Text, nullable=False)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default=text("1"))
    status: Mapped[str] = mapped_column(String(20), nullable=False, default=SOURCE_DRAFT, server_default=SOURCE_DRAFT)
    reviewed_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    chunks: Mapped[list["HistoryChunk"]] = relationship(
        back_populates="source", cascade="all, delete-orphan", passive_deletes=True, order_by="HistoryChunk.ord"
    )


class HistoryChunk(Base):
    """A retrievable passage. language_code is copied from the source so retrieval filters on one table."""

    __tablename__ = "history_chunks"
    __table_args__ = (
        UniqueConstraint("source_id", "ord", name="uq_history_chunks_source_ord"),
        Index("ix_history_chunks_language_code", "language_code"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    source_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("history_sources.id", ondelete="CASCADE"), nullable=False)
    language_code: Mapped[str] = mapped_column(String(10), ForeignKey("languages.code", ondelete="RESTRICT"), nullable=False)
    ord: Mapped[int] = mapped_column(Integer, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    embedding = mapped_column(EmbeddingType, nullable=True)  # set only when an embedding provider is configured

    source: Mapped[HistorySource] = relationship(back_populates="chunks")


class HistoryEpisode(Base):
    __tablename__ = "history_episodes"
    __table_args__ = (
        CheckConstraint(_in_list("status", EPISODE_STATUSES), name="status_valid"),
        UniqueConstraint("language_code", "slug", "narration_language", "version", name="uq_history_episodes_identity"),
        Index("ix_history_episodes_language_status", "language_code", "status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    language_code: Mapped[str] = mapped_column(String(10), ForeignKey("languages.code", ondelete="RESTRICT"), nullable=False)
    slug: Mapped[str] = mapped_column(String(100), nullable=False)
    narration_language: Mapped[str] = mapped_column(String(10), nullable=False, default="en", server_default="en")
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default=text("1"))
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    synopsis: Mapped[str] = mapped_column(Text, nullable=False)
    era: Mapped[str] = mapped_column(String(60), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default=text("0"))
    runtime_s: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default=text("0"))
    cover_ref: Mapped[str | None] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(20), nullable=False, default=EPISODE_DRAFT, server_default=EPISODE_DRAFT)
    research_json: Mapped[dict | None] = mapped_column(JSON)    # structured research notes (agent 1 output)
    validation_json: Mapped[dict | None] = mapped_column(JSON)  # the recorded fact-check outcome (never inferred)
    prompt_versions: Mapped[dict | None] = mapped_column(JSON)
    approved_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    scenes: Mapped[list["HistoryScene"]] = relationship(
        back_populates="episode", cascade="all, delete-orphan", passive_deletes=True, order_by="HistoryScene.ord"
    )


class HistoryScene(Base):
    __tablename__ = "history_scenes"
    __table_args__ = (UniqueConstraint("episode_id", "ord", name="uq_history_scenes_episode_ord"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    episode_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("history_episodes.id", ondelete="CASCADE"), nullable=False)
    ord: Mapped[int] = mapped_column(Integer, nullable=False)
    narration: Mapped[str] = mapped_column(Text, nullable=False)
    subtitles: Mapped[list] = mapped_column(JSON, nullable=False)    # [{start, end, text}] relative to the scene start
    visual_plan: Mapped[dict] = mapped_column(JSON, nullable=False)  # location, period, characters, camera, lighting, ...
    claims: Mapped[list] = mapped_column(JSON, nullable=False)       # [{text, kind, chunk_ids}] with kinds in CLAIM_KINDS
    transition: Mapped[str] = mapped_column(String(40), nullable=False, default="cut", server_default="cut")
    dramatised: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=text("false"))
    duration_s: Mapped[float] = mapped_column(Float, nullable=False)
    audio_ref: Mapped[str | None] = mapped_column(String(500))
    asset_ref: Mapped[str | None] = mapped_column(String(500))

    episode: Mapped[HistoryEpisode] = relationship(back_populates="scenes")


class HistoryProgress(Base):
    """Viewing progress only. It never touches XP, streaks, unit progress or achievements."""

    __tablename__ = "history_progress"
    __table_args__ = (Index("ix_history_progress_user_language", "user_id", "language_code"),)

    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    episode_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("history_episodes.id", ondelete="CASCADE"), primary_key=True
    )
    language_code: Mapped[str] = mapped_column(String(10), ForeignKey("languages.code", ondelete="RESTRICT"), nullable=False)
    position_s: Mapped[float] = mapped_column(Float, nullable=False, default=0, server_default=text("0"))
    completed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=text("false"))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class HistoryGenerationRun(Base):
    """One execution of the offline agent workflow: what ran, how far it got, why it failed, what it cost."""

    __tablename__ = "history_generation_runs"
    __table_args__ = (Index("ix_history_generation_runs_language", "language_code"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    language_code: Mapped[str] = mapped_column(String(10), ForeignKey("languages.code", ondelete="RESTRICT"), nullable=False)
    topic: Mapped[str] = mapped_column(String(200), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default=RUN_RUNNING, server_default=RUN_RUNNING)
    stage: Mapped[str | None] = mapped_column(String(40))
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default=text("0"))
    error: Mapped[str | None] = mapped_column(Text)
    usage_json: Mapped[dict | None] = mapped_column(JSON)  # model calls, token counts when the provider reports them
    episode_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("history_episodes.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
