"""daily goal

Adds user_learning_settings.daily_goal_xp (default 20, CHECK 10..500) for the learner dashboard. Additive only:
existing rows take the default and no other table or data is touched.

Revision ID: 0005
Revises: 0004
Create Date: 2026-10-10

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0005"
down_revision: Union[str, None] = "0004"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "user_learning_settings",
        sa.Column("daily_goal_xp", sa.Integer(), server_default=sa.text("20"), nullable=False),
    )
    op.create_check_constraint(
        op.f("ck_user_learning_settings_daily_goal_xp_valid"), "user_learning_settings", "daily_goal_xp BETWEEN 10 AND 500"
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_user_learning_settings_daily_goal_xp_valid"), "user_learning_settings", type_="check")
    op.drop_column("user_learning_settings", "daily_goal_xp")
