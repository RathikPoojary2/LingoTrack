"""translation cache

Adds translation_cache for cached interface-text translations (Feature 09). Additive only: one new table,
no existing table or row is altered and nothing is seeded.

Revision ID: 0007
Revises: 0006
Create Date: 2026-10-11

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0007"
down_revision: Union[str, None] = "0006"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "translation_cache",
        sa.Column("language_code", sa.String(length=10), nullable=False),
        sa.Column("source_hash", sa.String(length=64), nullable=False),
        sa.Column("source_text", sa.Text(), nullable=False),
        sa.Column("translated_text", sa.Text(), nullable=False),
        sa.Column("origin", sa.String(length=10), server_default=sa.text("'machine'"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("origin IN ('machine', 'manual')", name=op.f("ck_translation_cache_origin_valid")),
        sa.CheckConstraint("language_code <> 'en'", name=op.f("ck_translation_cache_not_source_language")),
        sa.ForeignKeyConstraint(
            ["language_code"], ["languages.code"], name=op.f("fk_translation_cache_language_code_languages"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("language_code", "source_hash", name=op.f("pk_translation_cache")),
    )


def downgrade() -> None:
    op.drop_table("translation_cache")
