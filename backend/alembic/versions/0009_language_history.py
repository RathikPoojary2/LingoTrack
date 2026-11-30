"""language history (cinematic documentary with RAG)

Adds history_sources, history_chunks (with a pgvector embedding column), history_episodes, history_scenes,
history_progress and history_generation_runs. Additive only: no existing table or row is changed. On PostgreSQL it
enables the `vector` extension (CREATE EXTENSION IF NOT EXISTS) and adds an HNSW cosine index; Neon supports pgvector,
but review this step before applying. No content is seeded here: sources are ingested and approved through the operator
commands in app/cli_history.py.

Revision ID: 0009
Revises: 0008
Create Date: 2026-10-15

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from pgvector.sqlalchemy import Vector

# revision identifiers, used by Alembic.
revision: str = "0009"
down_revision: Union[str, None] = "0008"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

DIMENSIONS = 768


def _ts(name: str) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False)


def upgrade() -> None:
    is_postgres = op.get_bind().dialect.name == "postgresql"
    if is_postgres:
        op.execute("CREATE EXTENSION IF NOT EXISTS vector")

    op.create_table(
        "history_sources",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("language_code", sa.String(length=10), nullable=False),
        sa.Column("era", sa.String(length=60), nullable=False),
        sa.Column("topic", sa.String(length=120), nullable=False),
        sa.Column("document_title", sa.String(length=200), nullable=False),
        sa.Column("source_title", sa.String(length=300), nullable=False),
        sa.Column("source_url", sa.String(length=2048), nullable=False),
        sa.Column("source_type", sa.String(length=40), nullable=False),
        sa.Column("license", sa.String(length=200), nullable=True),
        sa.Column("content_language", sa.String(length=10), server_default="en", nullable=False),
        sa.Column("content_text", sa.Text(), nullable=False),
        sa.Column("content_hash", sa.String(length=64), nullable=False),
        sa.Column("version", sa.Integer(), server_default=sa.text("1"), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="draft", nullable=False),
        sa.Column("reviewed_by", sa.Uuid(), nullable=True),
        _ts("created_at"),
        _ts("updated_at"),
        sa.CheckConstraint("status IN ('draft', 'approved', 'rejected')", name=op.f("ck_history_sources_status_valid")),
        sa.ForeignKeyConstraint(
            ["language_code"], ["languages.code"], name=op.f("fk_history_sources_language_code_languages"), ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["reviewed_by"], ["users.id"], name=op.f("fk_history_sources_reviewed_by_users"), ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_history_sources")),
        sa.UniqueConstraint("language_code", "source_url", name="uq_history_sources_language_url"),
    )
    op.create_index("ix_history_sources_language_status", "history_sources", ["language_code", "status"])

    op.create_table(
        "history_chunks",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("source_id", sa.Uuid(), nullable=False),
        sa.Column("language_code", sa.String(length=10), nullable=False),
        sa.Column("ord", sa.Integer(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("embedding", Vector(DIMENSIONS) if is_postgres else sa.JSON(), nullable=True),
        sa.ForeignKeyConstraint(
            ["source_id"], ["history_sources.id"], name=op.f("fk_history_chunks_source_id_history_sources"), ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["language_code"], ["languages.code"], name=op.f("fk_history_chunks_language_code_languages"), ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_history_chunks")),
        sa.UniqueConstraint("source_id", "ord", name="uq_history_chunks_source_ord"),
    )
    op.create_index("ix_history_chunks_language_code", "history_chunks", ["language_code"])
    if is_postgres:
        op.execute("CREATE INDEX ix_history_chunks_embedding ON history_chunks USING hnsw (embedding vector_cosine_ops)")

    op.create_table(
        "history_episodes",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("language_code", sa.String(length=10), nullable=False),
        sa.Column("slug", sa.String(length=100), nullable=False),
        sa.Column("narration_language", sa.String(length=10), server_default="en", nullable=False),
        sa.Column("version", sa.Integer(), server_default=sa.text("1"), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("synopsis", sa.Text(), nullable=False),
        sa.Column("era", sa.String(length=60), nullable=False),
        sa.Column("sort_order", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("runtime_s", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("cover_ref", sa.String(length=500), nullable=True),
        sa.Column("status", sa.String(length=20), server_default="draft", nullable=False),
        sa.Column("research_json", sa.JSON(), nullable=True),
        sa.Column("validation_json", sa.JSON(), nullable=True),
        sa.Column("prompt_versions", sa.JSON(), nullable=True),
        sa.Column("approved_by", sa.Uuid(), nullable=True),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        _ts("created_at"),
        _ts("updated_at"),
        sa.CheckConstraint(
            "status IN ('draft', 'in_review', 'published', 'rejected', 'unpublished')",
            name=op.f("ck_history_episodes_status_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["language_code"], ["languages.code"], name=op.f("fk_history_episodes_language_code_languages"), ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["approved_by"], ["users.id"], name=op.f("fk_history_episodes_approved_by_users"), ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_history_episodes")),
        sa.UniqueConstraint("language_code", "slug", "narration_language", "version", name="uq_history_episodes_identity"),
    )
    op.create_index("ix_history_episodes_language_status", "history_episodes", ["language_code", "status"])

    op.create_table(
        "history_scenes",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("episode_id", sa.Uuid(), nullable=False),
        sa.Column("ord", sa.Integer(), nullable=False),
        sa.Column("narration", sa.Text(), nullable=False),
        sa.Column("subtitles", sa.JSON(), nullable=False),
        sa.Column("visual_plan", sa.JSON(), nullable=False),
        sa.Column("claims", sa.JSON(), nullable=False),
        sa.Column("transition", sa.String(length=40), server_default="cut", nullable=False),
        sa.Column("dramatised", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("duration_s", sa.Float(), nullable=False),
        sa.Column("audio_ref", sa.String(length=500), nullable=True),
        sa.Column("asset_ref", sa.String(length=500), nullable=True),
        sa.ForeignKeyConstraint(
            ["episode_id"], ["history_episodes.id"], name=op.f("fk_history_scenes_episode_id_history_episodes"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_history_scenes")),
        sa.UniqueConstraint("episode_id", "ord", name="uq_history_scenes_episode_ord"),
    )

    op.create_table(
        "history_progress",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("episode_id", sa.Uuid(), nullable=False),
        sa.Column("language_code", sa.String(length=10), nullable=False),
        sa.Column("position_s", sa.Float(), server_default=sa.text("0"), nullable=False),
        sa.Column("completed", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        _ts("updated_at"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_history_progress_user_id_users"), ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["episode_id"], ["history_episodes.id"], name=op.f("fk_history_progress_episode_id_history_episodes"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["language_code"], ["languages.code"], name=op.f("fk_history_progress_language_code_languages"), ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("user_id", "episode_id", name=op.f("pk_history_progress")),
    )
    op.create_index("ix_history_progress_user_language", "history_progress", ["user_id", "language_code"])

    op.create_table(
        "history_generation_runs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("language_code", sa.String(length=10), nullable=False),
        sa.Column("topic", sa.String(length=200), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="running", nullable=False),
        sa.Column("stage", sa.String(length=40), nullable=True),
        sa.Column("attempts", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("usage_json", sa.JSON(), nullable=True),
        sa.Column("episode_id", sa.Uuid(), nullable=True),
        _ts("created_at"),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["language_code"], ["languages.code"], name=op.f("fk_history_generation_runs_language_code_languages"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["episode_id"], ["history_episodes.id"], name=op.f("fk_history_generation_runs_episode_id_history_episodes"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_history_generation_runs")),
    )
    op.create_index("ix_history_generation_runs_language", "history_generation_runs", ["language_code"])


def downgrade() -> None:
    op.drop_index("ix_history_generation_runs_language", table_name="history_generation_runs")
    op.drop_table("history_generation_runs")
    op.drop_index("ix_history_progress_user_language", table_name="history_progress")
    op.drop_table("history_progress")
    op.drop_table("history_scenes")
    op.drop_index("ix_history_episodes_language_status", table_name="history_episodes")
    op.drop_table("history_episodes")
    op.drop_index("ix_history_chunks_language_code", table_name="history_chunks")
    op.drop_table("history_chunks")  # also drops its HNSW index; the `vector` extension is left in place
    op.drop_index("ix_history_sources_language_status", table_name="history_sources")
    op.drop_table("history_sources")
