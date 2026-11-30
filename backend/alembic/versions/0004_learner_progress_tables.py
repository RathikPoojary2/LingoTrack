"""learner progress tables

Adds unit_progress, challenge_attempts, question_answers and user_vocabulary. Additive only; no data is
seeded (no fake progress or attempts).

Revision ID: 0004
Revises: 0003
Create Date: 2026-10-10

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0004"
down_revision: Union[str, None] = "0003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "unit_progress",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("unit_id", sa.Uuid(), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("passed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("attempts_count", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("last_correct", sa.Integer(), nullable=True),
        sa.Column("last_total", sa.Integer(), nullable=True),
        sa.Column("last_attempt_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("passed_at IS NULL OR completed_at IS NOT NULL", name=op.f("ck_unit_progress_passed_requires_completed")),
        sa.CheckConstraint("attempts_count >= 0", name=op.f("ck_unit_progress_attempts_count_valid")),
        sa.CheckConstraint("(last_correct IS NULL) = (last_total IS NULL)", name=op.f("ck_unit_progress_last_score_complete")),
        sa.CheckConstraint(
            "last_correct IS NULL OR (last_total >= 1 AND last_correct >= 0 AND last_correct <= last_total)",
            name=op.f("ck_unit_progress_last_score_valid"),
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_unit_progress_user_id_users"), ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["unit_id"], ["units.id"], name=op.f("fk_unit_progress_unit_id_units"), ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("user_id", "unit_id", name=op.f("pk_unit_progress")),
    )
    op.create_index("ix_unit_progress_unit_id", "unit_progress", ["unit_id"], unique=False)

    op.create_table(
        "challenge_attempts",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("unit_id", sa.Uuid(), nullable=False),
        sa.Column("attempt_id", sa.Uuid(), nullable=False),
        sa.Column("attempt_number", sa.Integer(), nullable=False),
        sa.Column("correct_count", sa.Integer(), nullable=False),
        sa.Column("total_count", sa.Integer(), nullable=False),
        sa.Column("passed", sa.Boolean(), nullable=False),
        sa.Column("pass_threshold_percent", sa.Integer(), nullable=False),
        sa.Column("xp_awarded", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("request_hash", sa.String(length=64), nullable=False),
        sa.Column("submitted_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("attempt_number >= 1", name=op.f("ck_challenge_attempts_attempt_number_valid")),
        sa.CheckConstraint(
            "total_count >= 1 AND correct_count >= 0 AND correct_count <= total_count",
            name=op.f("ck_challenge_attempts_counts_valid"),
        ),
        sa.CheckConstraint("pass_threshold_percent BETWEEN 1 AND 100", name=op.f("ck_challenge_attempts_threshold_valid")),
        sa.CheckConstraint(
            "passed = (correct_count * 100 >= pass_threshold_percent * total_count)",
            name=op.f("ck_challenge_attempts_passed_matches_rule"),
        ),
        sa.CheckConstraint("xp_awarded >= 0 AND (xp_awarded = 0 OR passed)", name=op.f("ck_challenge_attempts_xp_only_on_pass")),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_challenge_attempts_user_id_users"), ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["unit_id"], ["units.id"], name=op.f("fk_challenge_attempts_unit_id_units"), ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_challenge_attempts")),
        sa.UniqueConstraint("user_id", "attempt_id", name="uq_challenge_attempts_user_id_attempt_id"),
        sa.UniqueConstraint("user_id", "unit_id", "attempt_number", name="uq_challenge_attempts_user_unit_attempt_number"),
    )
    op.create_index(
        "uq_challenge_attempts_one_xp_award", "challenge_attempts", ["user_id", "unit_id"], unique=True,
        postgresql_where=sa.text("xp_awarded > 0"),
    )

    op.create_table(
        "question_answers",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("question_id", sa.Uuid(), nullable=False),
        sa.Column("submission_id", sa.Uuid(), nullable=True),
        sa.Column("challenge_attempt_id", sa.Uuid(), nullable=True),
        sa.Column("attempt_number", sa.Integer(), nullable=False),
        sa.Column("answer", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("is_correct", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("xp_awarded", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("request_hash", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("attempt_number >= 1", name=op.f("ck_question_answers_attempt_number_valid")),
        sa.CheckConstraint("(submission_id IS NULL) <> (challenge_attempt_id IS NULL)", name=op.f("ck_question_answers_exactly_one_source")),
        sa.CheckConstraint("xp_awarded >= 0 AND (xp_awarded = 0 OR is_correct)", name=op.f("ck_question_answers_xp_only_when_correct")),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_question_answers_user_id_users"), ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["question_id"], ["questions.id"], name=op.f("fk_question_answers_question_id_questions"), ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(
            ["challenge_attempt_id"], ["challenge_attempts.id"],
            name=op.f("fk_question_answers_challenge_attempt_id_challenge_attempts"), ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_question_answers")),
        sa.UniqueConstraint("user_id", "submission_id", name="uq_question_answers_user_id_submission_id"),
        sa.UniqueConstraint("user_id", "question_id", "attempt_number", name="uq_question_answers_user_question_attempt_number"),
    )
    op.create_index(
        "uq_question_answers_one_xp_award", "question_answers", ["user_id", "question_id"], unique=True,
        postgresql_where=sa.text("xp_awarded > 0"),
    )
    op.create_index("ix_question_answers_challenge_attempt_id", "question_answers", ["challenge_attempt_id"], unique=False)

    op.create_table(
        "user_vocabulary",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("vocabulary_id", sa.Uuid(), nullable=False),
        sa.Column("first_seen_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_user_vocabulary_user_id_users"), ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["vocabulary_id"], ["vocabulary.id"], name=op.f("fk_user_vocabulary_vocabulary_id_vocabulary"), ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("user_id", "vocabulary_id", name=op.f("pk_user_vocabulary")),
    )


def downgrade() -> None:
    op.drop_table("user_vocabulary")
    op.drop_index("ix_question_answers_challenge_attempt_id", table_name="question_answers")
    op.drop_index("uq_question_answers_one_xp_award", table_name="question_answers")
    op.drop_table("question_answers")
    op.drop_index("uq_challenge_attempts_one_xp_award", table_name="challenge_attempts")
    op.drop_table("challenge_attempts")
    op.drop_index("ix_unit_progress_unit_id", table_name="unit_progress")
    op.drop_table("unit_progress")
