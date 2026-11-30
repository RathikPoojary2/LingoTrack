"""language catalogue expansion: locale, text direction and the new learning-language candidates

Adds `locale` (BCP-47) and `text_direction` ('ltr' | 'rtl') to `languages`, fills them in for the existing rows, and adds the fifteen
languages that were not in the catalogue yet (ten Indian, five international). Additive and idempotent:
  * existing rows keep their code, flags and every user's saved settings; only the two new columns are filled in;
  * a language that already exists (for example one an admin created) is left exactly as it is (ON CONFLICT DO NOTHING);
  * the new rows are NOT learnable yet (is_learning_language = false): a language only becomes selectable once its beginner course
    has been seeded and its flag is switched on, so the UI never offers a language that has no lessons. No course content is seeded here.

Revision ID: 0011
Revises: 0010
Create Date: 2026-11-06

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0011"
down_revision: Union[str, None] = "0010"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# code -> (locale, text_direction) for the languages that already exist.
EXISTING_LOCALES = {
    "en": ("en-GB", "ltr"), "hi": ("hi-IN", "ltr"), "kn": ("kn-IN", "ltr"), "ta": ("ta-IN", "ltr"), "te": ("te-IN", "ltr"),
    "de": ("de-DE", "ltr"), "es": ("es-ES", "ltr"), "fr": ("fr-FR", "ltr"), "it": ("it-IT", "ltr"), "ja": ("ja-JP", "ltr"),
}

# code, name, native_name, flag, locale, text_direction, sort_order. Learning candidates only: never an interface language.
NEW_LANGUAGES = [
    ("ml", "Malayalam", "മലയാളം", "🇮🇳", "ml-IN", "ltr", 160),
    ("bn", "Bengali", "বাংলা", "🇮🇳", "bn-IN", "ltr", 170),
    ("mr", "Marathi", "मराठी", "🇮🇳", "mr-IN", "ltr", 180),
    ("gu", "Gujarati", "ગુજરાતી", "🇮🇳", "gu-IN", "ltr", 190),
    ("pa", "Punjabi", "ਪੰਜਾਬੀ", "🇮🇳", "pa-IN", "ltr", 200),
    ("or", "Odia", "ଓଡ଼ିଆ", "🇮🇳", "or-IN", "ltr", 210),
    ("ur", "Urdu", "اردو", "🇮🇳", "ur-IN", "rtl", 220),
    ("as", "Assamese", "অসমীয়া", "🇮🇳", "as-IN", "ltr", 230),
    ("sa", "Sanskrit", "संस्कृतम्", "🇮🇳", "sa-IN", "ltr", 240),
    ("kok", "Konkani", "कोंकणी", "🇮🇳", "kok-IN", "ltr", 250),
    ("ko", "Korean", "한국어", "🇰🇷", "ko-KR", "ltr", 260),
    ("zh", "Chinese (Mandarin)", "中文（普通话）", "🇨🇳", "zh-CN", "ltr", 270),
    ("pt", "Portuguese", "Português", "🇧🇷", "pt-BR", "ltr", 280),
    ("ar", "Arabic", "العربية", "🇸🇦", "ar-SA", "rtl", 290),
    ("ru", "Russian", "Русский", "🇷🇺", "ru-RU", "ltr", 300),
]


def upgrade() -> None:
    op.add_column("languages", sa.Column("locale", sa.String(length=16), nullable=True))
    op.add_column("languages", sa.Column("text_direction", sa.String(length=3), server_default="ltr", nullable=False))
    op.create_check_constraint(op.f("ck_languages_text_direction_valid"), "languages", "text_direction IN ('ltr', 'rtl')")

    languages = sa.table(
        "languages",
        sa.column("code", sa.String), sa.column("name", sa.String), sa.column("native_name", sa.String), sa.column("flag", sa.String),
        sa.column("interface_sentence", sa.String), sa.column("is_interface_language", sa.Boolean),
        sa.column("is_learning_language", sa.Boolean), sa.column("is_active", sa.Boolean), sa.column("sort_order", sa.Integer),
        sa.column("locale", sa.String), sa.column("text_direction", sa.String),
    )
    for code, (locale, direction) in EXISTING_LOCALES.items():
        op.execute(languages.update().where(languages.c.code == code).values(locale=locale, text_direction=direction))

    op.execute(
        postgresql.insert(languages)
        .values([
            {"code": code, "name": name, "native_name": native, "flag": flag, "interface_sentence": None,
             "is_interface_language": False, "is_learning_language": False, "is_active": True, "sort_order": order,
             "locale": locale, "text_direction": direction}
            for code, name, native, flag, locale, direction, order in NEW_LANGUAGES
        ])
        .on_conflict_do_nothing(index_elements=["code"])
    )


def downgrade() -> None:
    codes = ", ".join(f"'{row[0]}'" for row in NEW_LANGUAGES)
    # Fails (foreign keys are RESTRICT) if any user or course already uses one of these languages: nothing is ever deleted from under a learner.
    op.execute(f"DELETE FROM languages WHERE code IN ({codes})")
    op.drop_constraint(op.f("ck_languages_text_direction_valid"), "languages", type_="check")
    op.drop_column("languages", "text_direction")
    op.drop_column("languages", "locale")
