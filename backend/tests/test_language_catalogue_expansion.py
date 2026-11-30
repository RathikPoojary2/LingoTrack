"""The expanded language catalogue (migration 0011): data, honesty about content and voice support, text direction and the existing rules.

MOCKED: offline migration SQL and in-memory SQLite; Neon and Google are never contacted.
"""
import importlib.util
import io
import re
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config

from app.models.language import Language
from app.services import language_catalogue, speaking_languages
from tests.admin_fixtures import as_admin
from tests.content_fixtures import client, login, onboard, seeded, session_factory, verifier  # noqa: F401

BACKEND = Path(__file__).resolve().parent.parent
INDIAN = "kn hi ta te ml bn mr gu pa or ur as sa kok".split()
INTERNATIONAL = "en de es fr it ja ko zh pt ar ru".split()


def _load(name: str):
    path = next((BACKEND / "alembic" / "versions").glob(f"{name}_*.py"))
    spec = importlib.util.spec_from_file_location(f"m{name}", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


M2, M11 = _load("0002"), _load("0011")

# Unicode block of each new language's own script, as a character-class body.
SCRIPT_RANGE = {
    "ml": "ഀ-ൿ", "bn": "ঀ-৿", "mr": "ऀ-ॿ", "gu": "઀-૿", "pa": "਀-੿",
    "or": "଀-୿", "ur": "؀-ۿ", "as": "ঀ-৿", "sa": "ऀ-ॿ", "kok": "ऀ-ॿ",
    "ko": "가-힣", "zh": "一-鿿", "ar": "؀-ۿ", "ru": "Ѐ-ӿ", "pt": "A-Za-z",
}


def _config(buffer) -> Config:
    cfg = Config(str(BACKEND / "alembic.ini"), output_buffer=buffer)
    cfg.set_main_option("script_location", str(BACKEND / "alembic"))
    return cfg


@pytest.fixture
def expanded(session_factory):
    """The test catalogue already holds migration 0002's rows plus the rows migration 0011 adds (see tests/auth_fixtures.py)."""
    return session_factory


# --- the migration's data ---------------------------------------------------------------------------------------------------

def test_every_requested_language_is_in_the_catalogue_exactly_once():
    existing = {row[0] for row in M2.LANGUAGE_SEED}
    added = [row[0] for row in M11.NEW_LANGUAGES]
    assert len(added) == len(set(added)), "duplicate code in the migration"
    assert not existing & set(added), "migration 0011 must not re-add a language that already exists"
    assert set(INDIAN + INTERNATIONAL) == existing | set(added)
    assert set(INDIAN + INTERNATIONAL) == language_catalogue.PLANNED_LEARNING


def test_new_languages_have_their_own_script_in_the_native_name():
    for code, _, native, *_ in M11.NEW_LANGUAGES:
        assert re.search(f"[{SCRIPT_RANGE[code]}]", native), f"{code}: native name {native!r} is not written in its own script"


def test_only_urdu_and_arabic_are_right_to_left_and_every_locale_is_well_formed():
    everything = [(row[0], row[4], row[5]) for row in M11.NEW_LANGUAGES] + [(c, *v) for c, v in M11.EXISTING_LOCALES.items()]
    assert {code for code, _, direction in everything if direction == "rtl"} == {"ur", "ar"}
    assert all(re.fullmatch(r"[a-z]{2,3}-[A-Z]{2}", locale) and locale.split("-")[0] == code for code, locale, _ in everything)


def test_new_languages_are_not_learnable_before_they_have_lessons_and_are_never_interface_languages():
    """The migration seeds no course, so none of its rows may be learnable."""
    text = next((BACKEND / "alembic" / "versions").glob("0011_*.py")).read_text(encoding="utf-8")
    assert '"is_interface_language": False, "is_learning_language": False' in text


def test_migration_sql_is_additive_and_idempotent():
    up, down = io.StringIO(), io.StringIO()
    command.upgrade(_config(up), "0010:0011", sql=True)
    command.downgrade(_config(down), "0011:0010", sql=True)
    sql = up.getvalue()
    assert "ADD COLUMN locale" in sql and "ADD COLUMN text_direction" in sql and "ON CONFLICT (code) DO NOTHING" in sql
    for table in ("user_learning_settings", "users", "vocabulary", "courses", "units"):
        assert not re.search(rf"(UPDATE|DELETE FROM|INSERT INTO)\s+{table}\b", sql), f"must not touch {table}"
    assert "DELETE FROM languages WHERE code IN" in down.getvalue() and "DROP COLUMN locale" in down.getvalue()


# --- the API ----------------------------------------------------------------------------------------------------------------

def test_catalogue_api_reports_direction_locale_and_honest_statuses(client, expanded):
    by_code = {x["code"]: x for x in client.get("/languages").json()}
    assert len(by_code) == 25
    assert by_code["ur"]["text_direction"] == "rtl" and by_code["ar"]["text_direction"] == "rtl" and by_code["hi"]["text_direction"] == "ltr"
    assert by_code["kn"]["locale"] == "kn-IN" and by_code["ml"]["locale"] == "ml-IN"
    for code in ("ml", "bn", "ko", "ru", "hi", "kn"):
        assert by_code[code]["learning_status"] == "coming_soon" and by_code[code]["is_learning_language"] is False
    for code in ("de", "es", "fr", "it", "ja", "en"):
        assert by_code[code]["learning_status"] == "available"
    interface = {c for c, x in by_code.items() if x["is_interface_language"]}
    assert interface == {"en", "hi", "kn", "ta", "te"}  # the new languages are never interface languages


def test_voice_support_follows_the_provider_documentation_not_assumptions(client, expanded):
    by_code = {x["code"]: x["speaking_status"] for x in client.get("/languages").json()}
    for code in "hi kn ta te ml bn mr gu pa or ur as ko zh pt ar ru en de es fr it ja".split():
        assert by_code[code] == "documented", code
    assert by_code["sa"] == "unsupported" and by_code["kok"] == "unsupported"  # not in Google's Live API list


def test_nothing_is_marked_verified_without_a_real_audio_test():
    for code in INDIAN + INTERNATIONAL:
        assert speaking_languages.capabilities_for(code).verified_by_lingotrack is False


def test_scripts_are_known_for_every_catalogue_language():
    for code in INDIAN + INTERNATIONAL:
        assert speaking_languages.script_for(code), code


# --- the rules that must not change -------------------------------------------------------------------------------------------

def test_a_language_without_lessons_cannot_be_chosen_to_learn(client, expanded):
    login(client, "alice-token")
    for code in ("ml", "ur", "sa", "ru"):
        response = client.post("/onboarding", json={"interface_language": "en", "learning_language": code, "level": "A1"})
        assert response.status_code == 422, code
    assert client.post("/onboarding", json={"interface_language": "en", "learning_language": "de", "level": "A1"}).status_code == 201


def test_learning_language_still_cannot_equal_the_interface_language(client, expanded):
    login(client, "alice-token")
    assert client.post("/onboarding", json={"interface_language": "hi", "learning_language": "hi", "level": "A1"}).status_code == 422


def test_existing_learners_keep_their_languages_after_the_catalogue_grows(client, session_factory):
    onboard(client, "alice-token", interface="hi", learning="es", unlock_all=False)
    before = client.get("/settings").json()
    with session_factory() as db:  # the catalogue changes underneath the learner (an admin edits a row)
        db.get(Language, "ml").sort_order = 5
        db.commit()
    after = client.get("/settings").json()
    assert after["interface_language"] == before["interface_language"] and after["learning_language"] == before["learning_language"]


def test_admin_cannot_switch_a_language_on_for_learners_before_a_course_is_published(client, seeded, expanded):
    as_admin(client, seeded)
    response = client.patch("/admin/languages/ml", json={"is_learning_language": True})
    assert response.status_code == 409 and "course" in response.json()["detail"].lower()
    with expanded() as db:
        assert db.get(Language, "ml").is_learning_language is False
