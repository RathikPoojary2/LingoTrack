"""Checks the Alembic migration offline (generates SQL; never connects to a database)."""
import io
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory

BACKEND = Path(__file__).resolve().parent.parent


def _config(buffer=None) -> Config:
    cfg = Config(str(BACKEND / "alembic.ini"), output_buffer=buffer)
    cfg.set_main_option("script_location", str(BACKEND / "alembic"))
    return cfg


def test_single_migration_head():
    assert ScriptDirectory.from_config(_config()).get_heads() == ["0014"]


def test_0014_sql_adds_unit_progress_checkpoint_columns_with_constraint():
    buffer = io.StringIO()
    command.upgrade(_config(buffer), "0013:0014", sql=True)
    sql = buffer.getvalue()
    assert "ALTER TABLE unit_progress" in sql
    assert "lesson_checkpoint" in sql
    assert "checkpoint_version" in sql
    assert "checkpoint_updated_at" in sql
    assert "ck_unit_progress_checkpoint_version_valid" in sql


def test_0014_downgrade_sql_only_drops_checkpoint_columns():
    buffer = io.StringIO()
    command.downgrade(_config(buffer), "0014:0013", sql=True)
    sql = buffer.getvalue()
    assert "ck_unit_progress_checkpoint_version_valid" in sql
    assert "DROP COLUMN checkpoint_updated_at" in sql
    assert "DROP COLUMN checkpoint_version" in sql
    assert "DROP COLUMN lesson_checkpoint" in sql
    assert "DROP TABLE unit_progress" not in sql
    assert "DROP TABLE refresh_sessions" not in sql


def test_0013_sql_creates_refresh_sessions_with_constraints():
    buffer = io.StringIO()
    command.upgrade(_config(buffer), "0012:0013", sql=True)
    sql = buffer.getvalue()
    assert "CREATE TABLE refresh_sessions" in sql
    assert "uq_refresh_sessions_token_hash" in sql
    assert "fk_refresh_sessions_user_id_users" in sql
    assert "fk_refresh_sessions_replaced_by_id_refresh_sessions" in sql
    assert "ix_refresh_sessions_user_id" in sql
    assert "ix_refresh_sessions_family_id" in sql


def test_0013_downgrade_sql_only_drops_refresh_sessions():
    buffer = io.StringIO()
    command.downgrade(_config(buffer), "0013:0012", sql=True)
    sql = buffer.getvalue()
    assert "DROP TABLE refresh_sessions" in sql
    assert "DROP TABLE speaking_journal_entries" not in sql


def test_0012_sql_creates_speaking_journal_entries_with_constraints():
    buffer = io.StringIO()
    command.upgrade(_config(buffer), "0011:0012", sql=True)
    sql = buffer.getvalue()
    assert "CREATE TABLE speaking_journal_entries" in sql
    assert "ck_speaking_journal_entries_mode_valid" in sql
    assert "ck_speaking_journal_entries_status_valid" in sql
    assert "fk_speaking_journal_entries_user_id_users" in sql
    assert "user_client_session" in sql
    assert "ix_speaking_journal_entries_user_finished" in sql


def test_0012_downgrade_sql_only_drops_speaking_journal_entries():
    buffer = io.StringIO()
    command.downgrade(_config(buffer), "0012:0011", sql=True)
    sql = buffer.getvalue()
    assert "DROP TABLE speaking_journal_entries" in sql
    assert "DROP TABLE users" not in sql


def test_upgrade_sql_creates_users_table():
    buffer = io.StringIO()
    command.upgrade(_config(buffer), "head", sql=True)
    sql = buffer.getvalue()
    assert "CREATE TABLE users" in sql
    assert "uq_users_google_sub" in sql
    assert "ck_users_role_valid" in sql
    assert "ck_users_status_valid" in sql
    assert "CREATE INDEX ix_users_email" in sql


def test_downgrade_sql_drops_users_table():
    buffer = io.StringIO()
    command.downgrade(_config(buffer), "0001:base", sql=True)
    assert "DROP TABLE users" in buffer.getvalue()


def test_0002_sql_creates_language_tables_with_constraints():
    buffer = io.StringIO()
    command.upgrade(_config(buffer), "0001:0002", sql=True)
    sql = buffer.getvalue()
    assert "CREATE TABLE languages" in sql
    assert "CREATE TABLE user_learning_settings" in sql
    assert "ck_user_learning_settings_languages_differ" in sql
    assert "ck_user_learning_settings_level_valid" in sql
    assert "fk_user_learning_settings_user_id_users" in sql
    assert "INSERT INTO languages" in sql
    assert "DROP" not in sql  # additive only


def test_0002_downgrade_sql_only_drops_its_own_tables():
    buffer = io.StringIO()
    command.downgrade(_config(buffer), "0002:0001", sql=True)
    sql = buffer.getvalue()
    assert "DROP TABLE user_learning_settings" in sql
    assert "DROP TABLE languages" in sql
    assert "DROP TABLE users" not in sql


def test_0003_sql_creates_content_tables_additively():
    buffer = io.StringIO()
    command.upgrade(_config(buffer), "0002:0003", sql=True)
    sql = buffer.getvalue()
    for table in (
        "courses", "sections", "units", "vocabulary", "vocabulary_translations",
        "sentences", "sentence_translations", "questions", "question_options",
    ):
        assert f"CREATE TABLE {table} " in sql, table
    assert "ck_units_pass_threshold_valid" in sql
    assert "ck_questions_type_valid" in sql
    assert "CREATE INDEX ix_question_options_question_id" in sql
    assert "INSERT INTO languages" not in sql  # no data seeded by the migration
    assert not [line for line in sql.splitlines() if line.strip().startswith(("DROP", "DELETE", "TRUNCATE", "ALTER"))]


def test_0003_downgrade_sql_only_drops_its_own_tables():
    buffer = io.StringIO()
    command.downgrade(_config(buffer), "0003:0002", sql=True)
    sql = buffer.getvalue()
    assert "DROP TABLE courses" in sql and "DROP TABLE question_options" in sql
    assert "DROP TABLE languages" not in sql and "DROP TABLE users" not in sql
    assert "DROP TABLE user_learning_settings" not in sql
