"""speaking journal persistence (speaking_journal_entries)

Adds speaking_journal_entries to persist finished speaking practice sessions, four-agent progress
(agent_states), and generated feedback asynchronously across page refreshes and devices. Additive only.

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-23

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0012"
down_revision: Union[str, None] = "0011"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

MODES = "'free', 'quest'"
STATUSES = "'pending', 'processing', 'completed', 'failed'"


def _now(name: str) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False)


def upgrade() -> None:
    op.create_table(
        "speaking_journal_entries",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("client_session_id", sa.String(length=80), nullable=False),
        sa.Column("language_code", sa.String(length=12), nullable=False),
        sa.Column("language_name", sa.String(length=80), nullable=False),
        sa.Column("level", sa.String(length=4), nullable=False),
        sa.Column("scenario", sa.String(length=40), nullable=False),
        sa.Column("mode", sa.String(length=16), nullable=False),
        sa.Column("character_id", sa.String(length=41), nullable=True),
        sa.Column("quest_id", sa.String(length=41), nullable=True),
        sa.Column("duration_seconds", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("learner_turns", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("turns", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="pending", nullable=False),
        sa.Column("agent_states", sa.JSON(), nullable=True),
        sa.Column("feedback", sa.JSON(), nullable=True),
        sa.Column("error_message", sa.String(length=300), nullable=True),
        _now("finished_at"),
        _now("created_at"),
        _now("updated_at"),
        sa.CheckConstraint(f"mode IN ({MODES})", name=op.f("ck_speaking_journal_entries_mode_valid")),
        sa.CheckConstraint(f"status IN ({STATUSES})", name=op.f("ck_speaking_journal_entries_status_valid")),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_speaking_journal_entries_user_id_users"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_speaking_journal_entries")),
        sa.UniqueConstraint("user_id", "client_session_id", name="user_client_session"),
    )
    op.create_index("ix_speaking_journal_entries_user_finished", "speaking_journal_entries", ["user_id", "finished_at"])


def downgrade() -> None:
    op.drop_index("ix_speaking_journal_entries_user_finished", table_name="speaking_journal_entries")
    op.drop_table("speaking_journal_entries")
