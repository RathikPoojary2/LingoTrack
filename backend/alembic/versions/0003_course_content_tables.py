"""course content tables

Adds courses, sections, units, vocabulary (+ translations), sentences (+ translations),
questions and question options. Additive only; no data is seeded by this migration
(content is loaded with `python -m app.seed.content`).

Revision ID: 0003
Revises: 0002
Create Date: 2026-10-10

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0003"
down_revision: Union[str, None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "courses",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("slug", sa.String(length=100), nullable=False),
        sa.Column("language_code", sa.String(length=10), nullable=False),
        sa.Column("level", sa.String(length=2), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("is_published", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("level IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')", name=op.f("ck_courses_level_valid")),
        sa.ForeignKeyConstraint(["language_code"], ["languages.code"], name=op.f("fk_courses_language_code_languages"), ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_courses")),
        sa.UniqueConstraint("slug", name=op.f("uq_courses_slug")),
    )
    op.create_index("ix_courses_language_code_is_published", "courses", ["language_code", "is_published"], unique=False)

    op.create_table(
        "sections",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("course_id", sa.Uuid(), nullable=False),
        sa.Column("slug", sa.String(length=100), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("goal", sa.Text(), nullable=True),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.Column("is_published", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.ForeignKeyConstraint(["course_id"], ["courses.id"], name=op.f("fk_sections_course_id_courses"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_sections")),
        sa.UniqueConstraint("course_id", "slug", name=op.f("uq_sections_course_slug")),
        sa.UniqueConstraint("course_id", "sort_order", name=op.f("uq_sections_course_sort_order")),
    )

    op.create_table(
        "units",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("section_id", sa.Uuid(), nullable=False),
        sa.Column("slug", sa.String(length=100), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("goal", sa.Text(), nullable=True),
        sa.Column("intro", sa.Text(), nullable=True),
        sa.Column("illustration_ref", sa.String(length=500), nullable=True),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.Column("pass_threshold_percent", sa.Integer(), server_default=sa.text("70"), nullable=False),
        sa.Column("is_published", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.CheckConstraint("pass_threshold_percent BETWEEN 1 AND 100", name=op.f("ck_units_pass_threshold_valid")),
        sa.ForeignKeyConstraint(["section_id"], ["sections.id"], name=op.f("fk_units_section_id_sections"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_units")),
        sa.UniqueConstraint("section_id", "slug", name=op.f("uq_units_section_slug")),
        sa.UniqueConstraint("section_id", "sort_order", name=op.f("uq_units_section_sort_order")),
    )

    op.create_table(
        "vocabulary",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("unit_id", sa.Uuid(), nullable=False),
        sa.Column("word", sa.String(length=200), nullable=False),
        sa.Column("pronunciation", sa.String(length=200), nullable=True),
        sa.Column("image_ref", sa.String(length=500), nullable=True),
        sa.Column("audio_ref", sa.String(length=500), nullable=True),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["unit_id"], ["units.id"], name=op.f("fk_vocabulary_unit_id_units"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_vocabulary")),
        sa.UniqueConstraint("unit_id", "word", name=op.f("uq_vocabulary_unit_word")),
        sa.UniqueConstraint("unit_id", "sort_order", name=op.f("uq_vocabulary_unit_sort_order")),
    )

    op.create_table(
        "vocabulary_translations",
        sa.Column("vocabulary_id", sa.Uuid(), nullable=False),
        sa.Column("language_code", sa.String(length=10), nullable=False),
        sa.Column("meaning", sa.String(length=300), nullable=False),
        sa.ForeignKeyConstraint(["vocabulary_id"], ["vocabulary.id"], name=op.f("fk_vocabulary_translations_vocabulary_id_vocabulary"), ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["language_code"], ["languages.code"], name=op.f("fk_vocabulary_translations_language_code_languages"), ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("vocabulary_id", "language_code", name=op.f("pk_vocabulary_translations")),
    )

    op.create_table(
        "sentences",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("unit_id", sa.Uuid(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("audio_ref", sa.String(length=500), nullable=True),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["unit_id"], ["units.id"], name=op.f("fk_sentences_unit_id_units"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_sentences")),
        sa.UniqueConstraint("unit_id", "sort_order", name=op.f("uq_sentences_unit_sort_order")),
    )

    op.create_table(
        "sentence_translations",
        sa.Column("sentence_id", sa.Uuid(), nullable=False),
        sa.Column("language_code", sa.String(length=10), nullable=False),
        sa.Column("translation", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["sentence_id"], ["sentences.id"], name=op.f("fk_sentence_translations_sentence_id_sentences"), ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["language_code"], ["languages.code"], name=op.f("fk_sentence_translations_language_code_languages"), ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("sentence_id", "language_code", name=op.f("pk_sentence_translations")),
    )

    op.create_table(
        "questions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("unit_id", sa.Uuid(), nullable=False),
        sa.Column("type", sa.String(length=30), nullable=False),
        sa.Column("prompt", sa.Text(), nullable=False),
        sa.Column("hint", sa.Text(), nullable=True),
        sa.Column("prompt_image_ref", sa.String(length=500), nullable=True),
        sa.Column("prompt_audio_ref", sa.String(length=500), nullable=True),
        sa.Column("explanation", sa.Text(), nullable=True),
        sa.Column("difficulty", sa.Integer(), server_default=sa.text("1"), nullable=False),
        sa.Column("is_challenge", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.Column("is_published", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("text_language_code", sa.String(length=10), server_default="en", nullable=False),
        sa.CheckConstraint(
            "type IN ('multiple_choice', 'image_selection', 'listening', 'drag_drop', "
            "'sentence_ordering', 'fill_blank', 'matching')",
            name=op.f("ck_questions_type_valid"),
        ),
        sa.CheckConstraint("difficulty BETWEEN 1 AND 3", name=op.f("ck_questions_difficulty_valid")),
        sa.ForeignKeyConstraint(["unit_id"], ["units.id"], name=op.f("fk_questions_unit_id_units"), ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["text_language_code"], ["languages.code"], name=op.f("fk_questions_text_language_code_languages"), ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_questions")),
        sa.UniqueConstraint("unit_id", "sort_order", name=op.f("uq_questions_unit_sort_order")),
    )

    op.create_table(
        "question_options",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("question_id", sa.Uuid(), nullable=False),
        sa.Column("text", sa.String(length=500), nullable=False),
        sa.Column("image_ref", sa.String(length=500), nullable=True),
        sa.Column("audio_ref", sa.String(length=500), nullable=True),
        sa.Column("side", sa.String(length=5), nullable=True),
        sa.Column("is_correct", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("correct_position", sa.Integer(), nullable=True),
        sa.Column("match_key", sa.String(length=100), nullable=True),
        sa.CheckConstraint("side IS NULL OR side IN ('left', 'right')", name=op.f("ck_question_options_side_valid")),
        sa.CheckConstraint("correct_position IS NULL OR correct_position >= 1", name=op.f("ck_question_options_correct_position_valid")),
        sa.ForeignKeyConstraint(["question_id"], ["questions.id"], name=op.f("fk_question_options_question_id_questions"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_question_options")),
    )
    op.create_index("ix_question_options_question_id", "question_options", ["question_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_question_options_question_id", table_name="question_options")
    op.drop_table("question_options")
    op.drop_table("questions")
    op.drop_table("sentence_translations")
    op.drop_table("sentences")
    op.drop_table("vocabulary_translations")
    op.drop_table("vocabulary")
    op.drop_table("units")
    op.drop_table("sections")
    op.drop_index("ix_courses_language_code_is_published", table_name="courses")
    op.drop_table("courses")
