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
    assert ScriptDirectory.from_config(_config()).get_heads() == ["0011"]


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
