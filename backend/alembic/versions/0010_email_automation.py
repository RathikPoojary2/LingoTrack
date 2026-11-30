"""email automation (outbox, preferences, suppressions, webhook dedupe)

Adds email_deliveries (the outbox and idempotency record), email_preferences, email_suppressions and
email_webhook_events. Additive only: no existing table or row is changed, nothing is seeded, and nothing is sent by
applying it. Existing users get no preference row; the application treats a missing row as "all nonessential email on",
which matches the existing user_learning_settings.notifications_enabled default.

Revision ID: 0010
Revises: 0009
Create Date: 2026-10-16

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0010"
down_revision: Union[str, None] = "0009"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

STATUSES = "'queued', 'sending', 'retrying', 'accepted', 'delivered', 'bounced', 'complained', 'failed', 'suppressed', 'skipped'"


def _now(name: str) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False)


def upgrade() -> None:
    op.create_table(
        "email_deliveries",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("idempotency_key", sa.String(length=200), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("recipient_email", sa.String(length=320), nullable=False),
        sa.Column("event_type", sa.String(length=60), nullable=False),
        sa.Column("template", sa.String(length=60), nullable=False),
        sa.Column("category", sa.String(length=20), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("subject", sa.String(length=300), nullable=True),
        sa.Column("status", sa.String(length=20), server_default="queued", nullable=False),
        sa.Column("attempts", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("next_attempt_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("provider", sa.String(length=30), nullable=True),
        sa.Column("provider_message_id", sa.String(length=100), nullable=True),
        sa.Column("last_error", sa.Text(), nullable=True),
        _now("created_at"),
        _now("updated_at"),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("delivered_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(f"status IN ({STATUSES})", name=op.f("ck_email_deliveries_status_valid")),
        sa.CheckConstraint(
            "category IN ('transactional', 'achievement', 'reminder')", name=op.f("ck_email_deliveries_category_valid")
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_email_deliveries_user_id_users"), ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_email_deliveries")),
        sa.UniqueConstraint("idempotency_key", name=op.f("uq_email_deliveries_idempotency_key")),
    )
    op.create_index("ix_email_deliveries_status_next", "email_deliveries", ["status", "next_attempt_at"])
    op.create_index("ix_email_deliveries_user_event", "email_deliveries", ["user_id", "event_type"])
    op.create_index("ix_email_deliveries_created_at", "email_deliveries", ["created_at"])
    op.create_index("ix_email_deliveries_provider_message_id", "email_deliveries", ["provider_message_id"])

    op.create_table(
        "email_preferences",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("achievements", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("reminders", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("unsubscribed_at", sa.DateTime(timezone=True), nullable=True),
        _now("updated_at"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_email_preferences_user_id_users"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", name=op.f("pk_email_preferences")),
    )

    op.create_table(
        "email_suppressions",
        sa.Column("email", sa.String(length=320), nullable=False),
        sa.Column("reason", sa.String(length=20), nullable=False),
        _now("created_at"),
        sa.CheckConstraint("reason IN ('bounce', 'complaint')", name=op.f("ck_email_suppressions_reason_valid")),
        sa.PrimaryKeyConstraint("email", name=op.f("pk_email_suppressions")),
    )

    op.create_table(
        "email_webhook_events",
        sa.Column("id", sa.String(length=120), nullable=False),
        _now("received_at"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_email_webhook_events")),
    )


def downgrade() -> None:
    op.drop_table("email_webhook_events")
    op.drop_table("email_suppressions")
    op.drop_table("email_preferences")
    op.drop_index("ix_email_deliveries_provider_message_id", table_name="email_deliveries")
    op.drop_index("ix_email_deliveries_created_at", table_name="email_deliveries")
    op.drop_index("ix_email_deliveries_user_event", table_name="email_deliveries")
    op.drop_index("ix_email_deliveries_status_next", table_name="email_deliveries")
    op.drop_table("email_deliveries")
