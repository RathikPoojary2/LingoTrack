"""question vocabulary links

Adds question_vocabulary, linking questions to the vocabulary words they exercise (Feature 07: vocabulary
mastery and revision). Additive only: one new table, no existing table or row is altered and no data is seeded
here (the links come from the content seed, run separately and only on explicit approval).

Revision ID: 0006
Revises: 0005
Create Date: 2026-10-10

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0006"
down_revision: Union[str, None] = "0005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "question_vocabulary",
        sa.Column("question_id", sa.Uuid(), nullable=False),
        sa.Column("vocabulary_id", sa.Uuid(), nullable=False),
        sa.PrimaryKeyConstraint("question_id", "vocabulary_id", name=op.f("pk_question_vocabulary")),
        sa.ForeignKeyConstraint(
            ["question_id"], ["questions.id"], name=op.f("fk_question_vocabulary_question_id_questions"), ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["vocabulary_id"], ["vocabulary.id"], name=op.f("fk_question_vocabulary_vocabulary_id_vocabulary"), ondelete="CASCADE"
        ),
    )
    op.create_index("ix_question_vocabulary_vocabulary_id", "question_vocabulary", ["vocabulary_id"])


def downgrade() -> None:
    op.drop_index("ix_question_vocabulary_vocabulary_id", table_name="question_vocabulary")
    op.drop_table("question_vocabulary")
