"""unit progress checkpoint

Adds lesson_checkpoint, checkpoint_version, and checkpoint_updated_at columns to
unit_progress for cross-device lesson resume and conflict-safe synchronization.

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-25

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0014"
down_revision: Union[str, None] = "0013"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "unit_progress",
        sa.Column(
            "lesson_checkpoint",
            sa.JSON().with_variant(postgresql.JSONB(), "postgresql"),
            nullable=True,
        ),
    )
    op.add_column(
        "unit_progress",
        sa.Column(
            "checkpoint_version",
            sa.Integer(),
            server_default=sa.text("0"),
            nullable=False,
        ),
    )
    op.add_column(
        "unit_progress",
        sa.Column(
            "checkpoint_updated_at",
            sa.DateTime(timezone=True),
            nullable=True,
        ),
    )
    op.create_check_constraint(
        "checkpoint_version_valid",
        "unit_progress",
        "checkpoint_version >= 0",
    )


def downgrade() -> None:
    op.drop_constraint(
        "checkpoint_version_valid",
        "unit_progress",
        type_="check",
    )
    op.drop_column("unit_progress", "checkpoint_updated_at")
    op.drop_column("unit_progress", "checkpoint_version")
    op.drop_column("unit_progress", "lesson_checkpoint")
