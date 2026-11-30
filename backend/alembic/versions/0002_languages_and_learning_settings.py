"""languages and user_learning_settings

Adds the supported-languages table (seeded from mvp.md section 6) and the per-user
learning settings table whose row existence marks onboarding as completed.

Revision ID: 0002
Revises: 0001
Create Date: 2026-10-10

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0002"
down_revision: Union[str, None] = "0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Initial reference data: interface languages (mvp.md step 1) and learning languages (step 2).
# code, name, native_name, flag, interface_sentence, is_interface_language, is_learning_language, sort_order
LANGUAGE_SEED = [
    ("en", "English", "English", "🇬🇧", "I speak English", True, True, 10),
    ("hi", "Hindi", "हिंदी", "🇮🇳", "मैं हिंदी बोलता/बोलती हूँ", True, False, 20),
    ("kn", "Kannada", "ಕನ್ನಡ", "🇮🇳", "ನಾನು ಕನ್ನಡ ಮಾತನಾಡುತ್ತೇನೆ", True, False, 30),
    ("ta", "Tamil", "தமிழ்", "🇮🇳", "நான் தமிழ் பேசுகிறேன்", True, False, 40),
    ("te", "Telugu", "తెలుగు", "🇮🇳", "నేను తెలుగు మాట్లాడుతాను", True, False, 50),
    ("de", "German", "Deutsch", "🇩🇪", None, False, True, 110),
    ("es", "Spanish", "Español", "🇪🇸", None, False, True, 120),
    ("fr", "French", "Français", "🇫🇷", None, False, True, 130),
    ("it", "Italian", "Italiano", "🇮🇹", None, False, True, 140),
    ("ja", "Japanese", "日本語", "🇯🇵", None, False, True, 150),
]


def upgrade() -> None:
    languages = op.create_table(
        "languages",
        sa.Column("code", sa.String(length=10), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("native_name", sa.String(length=100), nullable=False),
        sa.Column("flag", sa.String(length=16), nullable=True),
        sa.Column("interface_sentence", sa.String(length=200), nullable=True),
        sa.Column("is_interface_language", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("is_learning_language", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("sort_order", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.CheckConstraint(
            "NOT is_interface_language OR interface_sentence IS NOT NULL",
            name=op.f("ck_languages_interface_sentence_required"),
        ),
        sa.PrimaryKeyConstraint("code", name=op.f("pk_languages")),
    )
    op.bulk_insert(
        languages,
        [
            {
                "code": code,
                "name": name,
                "native_name": native_name,
                "flag": flag,
                "interface_sentence": sentence,
                "is_interface_language": is_interface,
                "is_learning_language": is_learning,
                "sort_order": sort_order,
            }
            for code, name, native_name, flag, sentence, is_interface, is_learning, sort_order in LANGUAGE_SEED
        ],
    )

    op.create_table(
        "user_learning_settings",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("interface_language_code", sa.String(length=10), nullable=False),
        sa.Column("learning_language_code", sa.String(length=10), nullable=False),
        sa.Column("level", sa.String(length=2), server_default="A1", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "interface_language_code <> learning_language_code",
            name=op.f("ck_user_learning_settings_languages_differ"),
        ),
        sa.CheckConstraint(
            "level IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')",
            name=op.f("ck_user_learning_settings_level_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"],
            name=op.f("fk_user_learning_settings_user_id_users"), ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["interface_language_code"], ["languages.code"],
            name=op.f("fk_user_learning_settings_interface_language_code_languages"), ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["learning_language_code"], ["languages.code"],
            name=op.f("fk_user_learning_settings_learning_language_code_languages"), ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("user_id", name=op.f("pk_user_learning_settings")),
    )


def downgrade() -> None:
    op.drop_table("user_learning_settings")
    op.drop_table("languages")
