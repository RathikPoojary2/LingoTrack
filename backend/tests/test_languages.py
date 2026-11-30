"""GET /languages tests (isolated SQLite database seeded from the migration's rows)."""
from sqlalchemy import select

from app.models.language import Language
from tests.auth_fixtures import client, session_factory, verifier  # noqa: F401

FIELDS = {"code", "name", "native_name", "flag", "interface_sentence", "is_interface_language", "is_learning_language"}


def test_languages_are_public_without_login(client):
    response = client.get("/languages")
    assert response.status_code == 200
    assert isinstance(response.json(), list) and response.json()


def test_language_entries_have_the_documented_fields(client):
    for item in client.get("/languages").json():
        assert FIELDS <= set(item)


def test_interface_language_set_is_exactly_en_hi_kn_ta_te(client):
    codes = {x["code"] for x in client.get("/languages").json() if x["is_interface_language"]}
    assert codes == {"en", "hi", "kn", "ta", "te"}


def test_learning_language_set_is_exactly_en_de_es_fr_it_ja(client):
    codes = {x["code"] for x in client.get("/languages").json() if x["is_learning_language"]}
    assert codes == {"en", "de", "es", "fr", "it", "ja"}


def test_indian_languages_are_not_learning_languages(client):
    by_code = {x["code"]: x for x in client.get("/languages").json()}
    for code in ("hi", "kn", "ta", "te"):
        assert by_code[code]["is_learning_language"] is False


def test_european_and_japanese_are_not_interface_languages(client):
    by_code = {x["code"]: x for x in client.get("/languages").json()}
    for code in ("de", "es", "fr", "it", "ja"):
        assert by_code[code]["is_interface_language"] is False


def test_languages_are_ordered_by_sort_order(client, session_factory):
    returned = [x["code"] for x in client.get("/languages").json()]
    with session_factory() as db:
        expected = [l.code for l in db.scalars(select(Language).order_by(Language.sort_order, Language.name))]
    assert returned == expected


def test_inactive_language_is_hidden(client, session_factory):
    assert "de" in {x["code"] for x in client.get("/languages").json()}
    with session_factory() as db:
        db.get(Language, "de").is_active = False
        db.commit()
    assert "de" not in {x["code"] for x in client.get("/languages").json()}
