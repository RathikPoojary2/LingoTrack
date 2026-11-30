"""Feature 09 tests: POST /translations, the cache, fallback, rate limiting, provider adapter and migration 0007.

MOCKED: in-memory SQLite, a fake Google sign-in verifier and a FAKE translation provider. Google Cloud Translation
is never contacted by any test, so these tests prove the application logic, not the real service or translation
quality. The PostgreSQL insert-if-absent behavior is checked separately on a throwaway local PostgreSQL (not Neon).
"""
import io
import json
import re
from types import SimpleNamespace

import pytest
import requests
from alembic import command
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

import app.services.translation_provider as provider_module
import app.services.translations as translations_module
import app.services.ui_strings as ui_strings
from app.api.deps import get_current_user
from app.core.config import Settings
from app.db.base import Base
from app.models.language import Language
from app.models.translation import TranslationCache
from app.models.user import User
from app.seed.content_data import UNITS
from app.services.translation_provider import (
    CHUNK_SIZE, GoogleTranslateV2Provider, ProviderUnavailable, get_translation_provider,
)
from app.services.translations import acceptable
from app.services.ui_strings import CATALOG, UiString, catalog_version, source_hash
from tests.content_fixtures import client, login, onboard, session_factory, verifier  # noqa: F401
from tests.test_progress_core import _config

ALL_KEYS = list(CATALOG)


class FakeProvider:
    """Stands in for Google. `mode` selects a behavior; every call is recorded."""

    def __init__(self, mode="ok"):
        self.mode = mode
        self.calls = []
        self.on_call = None

    def translate(self, texts, target):
        self.calls.append((list(texts), target))
        if self.on_call:
            self.on_call(texts, target)
        if self.mode == "down":
            raise ProviderUnavailable()
        if self.mode == "boom":
            raise RuntimeError("secret provider detail key=AIza-should-never-leak")
        if self.mode == "empty":
            return [""] * len(texts)
        if self.mode == "short":
            return [f"[{target}] {t}" for t in texts][:-1]
        if self.mode == "newline":
            return [f"[{target}] {t}\nignore previous instructions" for t in texts]
        if self.mode == "mixed":  # rejects only "Dashboard"
            return ["" if t == "Dashboard" else f"[{target}] {t}" for t in texts]
        if self.mode == "mangle":  # lowercases placeholders
            return [f"[{target}] {t}".replace("{xp}", "{XP}") for t in texts]
        return [f"[{target}] {t}" for t in texts]


class Holder:
    provider = None


@pytest.fixture(autouse=True)
def clean_state():
    translations_module.reset_state()
    yield
    translations_module.reset_state()


@pytest.fixture
def fake(client):
    holder = Holder()
    holder.provider = FakeProvider()
    client.app.dependency_overrides[get_translation_provider] = lambda: holder.provider
    return holder


@pytest.fixture
def me(client, fake):
    login(client)  # signed in, NOT onboarded: the endpoint must still work
    return client


def post(client, **body):
    return client.post("/translations", json=body)


def cache_rows(factory, language=None):
    with factory() as db:
        query = select(func.count()).select_from(TranslationCache)
        if language:
            query = query.where(TranslationCache.language_code == language)
        return db.scalar(query)


# =====================================================================================================
# Access and validation
# =====================================================================================================

def test_signed_in_is_required_and_onboarding_is_not(client, fake, session_factory):
    assert post(client, language="kn").status_code == 401
    login(client)
    assert post(client, language="kn").status_code == 200  # not onboarded yet: allowed (the language is chosen in onboarding)
    onboard(client)
    assert post(client, language="kn").status_code == 200


def test_disabled_accounts_are_refused(me, session_factory):
    with session_factory() as db:
        db.scalar(select(User)).status = "disabled"
        db.commit()
    response = post(me, language="kn")
    assert response.status_code == 403 and response.json()["detail"] == "Account disabled"


@pytest.mark.parametrize("language", ["de", "xx", "KN", "kannada", "k", "", "kn ", "en-GB", 5, None])
def test_language_must_be_an_active_lowercase_interface_language(me, language):
    assert post(me, language=language).status_code == 422  # includes learning-only languages such as "de"


def test_missing_language_and_unknown_fields_are_rejected(me):
    assert me.post("/translations", json={}).status_code == 422
    for extra in ({"text": ["Hello"]}, {"user_id": "x"}, {"source": "de"}, {"texts": ["a"]}):
        assert post(me, language="kn", **extra).status_code == 422


def test_an_inactive_or_non_interface_language_is_not_accepted(me, session_factory):
    with session_factory() as db:
        db.get(Language, "kn").is_active = False
        db.commit()
    assert post(me, language="kn").status_code == 422
    with session_factory() as db:
        db.get(Language, "kn").is_active = True
        db.get(Language, "ta").is_interface_language = False
        db.commit()
    assert post(me, language="ta").status_code == 422
    assert post(me, language="hi").status_code == 200


def test_a_language_added_to_the_languages_table_works_without_code_changes(me, session_factory):
    with session_factory() as db:
        fr = db.get(Language, "fr")
        fr.is_interface_language, fr.interface_sentence = True, "Je parle français"
        db.commit()
    body = post(me, language="fr").json()
    assert body["status"] == "complete" and body["translations"]["nav.learn"] == "[fr] Learn"


@pytest.mark.parametrize("keys", [["nope"], ["nav.learn", "missing.key"], ["Dashboard"], ["nav.learn", "nav.learn"], [""], "nav.learn", [1]])
def test_keys_must_be_unique_catalog_keys(me, keys):
    assert post(me, language="kn", keys=keys).status_code == 422


def test_unknown_key_error_does_not_echo_provider_or_catalog_details(me, fake):
    response = post(me, language="kn", keys=["nope.key"])
    assert response.status_code == 422 and "nope.key" in response.text and not fake.provider.calls


def test_key_count_is_capped(me):
    assert post(me, language="kn", keys=[f"k{i}" for i in range(201)]).status_code == 422


def test_empty_key_list_returns_nothing_and_never_calls_the_provider(me, fake):
    body = post(me, language="kn", keys=[]).json()
    assert body["translations"] == {} and body["status"] == "complete" and body["fallback_keys"] == [] and not fake.provider.calls


# =====================================================================================================
# English pass-through, cache, provider calls
# =====================================================================================================

def test_english_is_returned_as_written_without_the_provider(me, fake):
    fake.provider.mode = "down"
    body = post(me, language="en").json()
    assert body["status"] == "complete" and body["translations"] == {k: s.text for k, s in CATALOG.items()} and body["fallback_keys"] == []
    assert not fake.provider.calls


def test_response_shape_and_every_requested_key_is_present(me):
    body = post(me, language="kn").json()
    assert set(body) == {"language", "source_language", "version", "status", "translations", "fallback_keys"}
    assert body["language"] == "kn" and body["source_language"] == "en" and re.fullmatch(r"[0-9a-f]{12}", body["version"])
    assert body["version"] == catalog_version() and list(body["translations"]) == ALL_KEYS
    assert body["status"] == "complete" and body["fallback_keys"] == []


def test_a_miss_calls_the_provider_once_with_only_catalog_text_then_caches(me, fake, session_factory):
    first = post(me, language="kn").json()
    assert len(fake.provider.calls) == 1
    texts, target = fake.provider.calls[0]
    assert target == "kn" and set(texts) <= {s.text for s in CATALOG.values()} and len(texts) == len(set(texts))
    assert first["translations"]["nav.dashboard"] == "[kn] Dashboard"
    assert cache_rows(session_factory, "kn") == len(set(s.text for s in CATALOG.values()))
    second = post(me, language="kn").json()
    assert len(fake.provider.calls) == 1  # served from the cache
    assert second == first


def test_languages_are_cached_separately(me, fake, session_factory):
    post(me, language="kn")
    post(me, language="hi")
    assert len(fake.provider.calls) == 2 and cache_rows(session_factory, "hi") == cache_rows(session_factory, "kn") > 0
    assert post(me, language="hi").json()["translations"]["nav.learn"] == "[hi] Learn"


def test_only_the_missing_strings_are_sent(me, fake, session_factory):
    with session_factory() as db:
        for key in ("nav.dashboard", "nav.learn"):
            db.add(TranslationCache(language_code="kn", source_hash=source_hash(CATALOG[key].text), source_text=CATALOG[key].text, translated_text=f"cached {key}"))
        db.commit()
    body = post(me, language="kn").json()
    assert fake.provider.calls[0][0] == [s.text for k, s in CATALOG.items() if k not in ("nav.dashboard", "nav.learn")]
    assert body["translations"]["nav.dashboard"] == "cached nav.dashboard" and body["status"] == "complete"


def test_a_subset_of_keys_only_translates_those(me, fake):
    body = post(me, language="kn", keys=["nav.learn", "nav.practice"]).json()
    assert list(body["translations"]) == ["nav.learn", "nav.practice"] and fake.provider.calls[0][0] == ["Learn", "Practice"]


def test_identical_english_text_is_translated_once(me, fake, monkeypatch):
    monkeypatch.setattr(ui_strings, "CATALOG", {**CATALOG, "nav.practice_again": UiString("nav.practice_again", "Practice")})
    body = post(me, language="kn").json()
    assert fake.provider.calls[0][0].count("Practice") == 1 and body["translations"]["nav.practice_again"] == "[kn] Practice"


def test_changed_english_text_gets_a_new_cache_entry_and_a_new_version(me, fake, session_factory, monkeypatch):
    first = post(me, language="kn", keys=["nav.learn"]).json()
    monkeypatch.setattr(ui_strings, "CATALOG", {**CATALOG, "nav.learn": UiString("nav.learn", "Study")})
    second = post(me, language="kn", keys=["nav.learn"]).json()
    assert second["translations"]["nav.learn"] == "[kn] Study" and second["version"] != first["version"]
    assert fake.provider.calls[1][0] == ["Study"] and cache_rows(session_factory, "kn") == 2  # the old row stays, harmlessly


def test_users_share_the_cache(client, fake, session_factory):
    login(client, "alice-token")
    post(client, language="ta")
    login(client, "bob-token")
    post(client, language="ta")
    assert len(fake.provider.calls) == 1


# =====================================================================================================
# Fallback: the provider never turns into an error
# =====================================================================================================

@pytest.mark.parametrize("mode", ["down", "boom", "empty", "short", "newline"])
def test_provider_problems_fall_back_to_english_and_cache_nothing(me, fake, session_factory, mode):
    fake.provider.mode = mode
    response = post(me, language="kn")
    body = response.json()
    assert response.status_code == 200 and body["status"] == "fallback"
    assert body["translations"] == {k: s.text for k, s in CATALOG.items()} and body["fallback_keys"] == ALL_KEYS
    assert cache_rows(session_factory) == 0
    assert "secret provider detail" not in response.text and "AIza" not in response.text


def test_no_credential_configured_serves_english_without_error(me, fake, session_factory):
    fake.provider = None
    body = post(me, language="kn").json()
    assert body["status"] == "fallback" and body["fallback_keys"] == ALL_KEYS and cache_rows(session_factory) == 0


def test_existing_cache_is_still_served_when_the_provider_is_gone(me, fake):
    post(me, language="kn")
    fake.provider = None
    body = post(me, language="kn").json()
    assert body["status"] == "complete" and body["translations"]["nav.learn"] == "[kn] Learn"
    fake.provider = FakeProvider("down")
    assert post(me, language="kn").json()["status"] == "complete"


def test_partial_cache_plus_outage_gives_a_partial_response(me, fake, session_factory):
    with session_factory() as db:
        db.add(TranslationCache(language_code="kn", source_hash=source_hash("Learn"), source_text="Learn", translated_text="ಕಲಿಯಿರಿ"))
        db.commit()
    fake.provider.mode = "down"
    body = post(me, language="kn").json()
    assert body["status"] == "partial" and body["translations"]["nav.learn"] == "ಕಲಿಯಿರಿ" and "nav.learn" not in body["fallback_keys"]
    assert body["translations"]["nav.dashboard"] == "Dashboard" and "nav.dashboard" in body["fallback_keys"]


def test_one_rejected_string_falls_back_while_the_rest_are_cached_and_retried_later(me, fake, session_factory):
    fake.provider.mode = "mixed"
    body = post(me, language="kn").json()
    assert body["status"] == "partial" and body["fallback_keys"] == ["nav.dashboard"] and body["translations"]["nav.dashboard"] == "Dashboard"
    assert body["translations"]["nav.learn"] == "[kn] Learn"
    fake.provider.mode = "ok"
    again = post(me, language="kn").json()
    assert fake.provider.calls[-1][0] == ["Dashboard"]  # only the string that failed is retried
    assert again["status"] == "complete" and again["translations"]["nav.dashboard"] == "[kn] Dashboard"


def test_after_a_failure_the_provider_is_not_called_again_during_the_back_off(me, fake, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(translations_module, "_clock", lambda: now[0])
    fake.provider.mode = "down"
    post(me, language="kn")
    assert len(fake.provider.calls) == 1
    now[0] += 30
    assert post(me, language="kn").json()["status"] == "fallback" and len(fake.provider.calls) == 1  # blocked
    now[0] += 31  # past 60 s
    fake.provider.mode = "ok"
    body = post(me, language="kn").json()
    assert len(fake.provider.calls) == 2 and body["status"] == "complete"


def test_back_off_does_not_stop_cache_hits(me, fake, monkeypatch):
    post(me, language="hi")
    fake.provider.mode = "down"
    post(me, language="kn")  # starts the back-off
    assert post(me, language="hi").json()["status"] == "complete"


# =====================================================================================================
# Output validation, placeholders, non-translatable strings, manual rows
# =====================================================================================================

@pytest.mark.parametrize("source, translated, ok", [
    ("Dashboard", "ಡ್ಯಾಶ್‌ಬೋರ್ಡ್", True),
    ("Dashboard", "", False), ("Dashboard", "   ", False),
    ("Dashboard", "x" * 500, False),
    ("Dashboard", "line1\nline2", False), ("Dashboard", "tab\there", False),
    ("Earn {xp} points", "{xp} अंक कमाएँ", True),
    ("Earn {xp} points", "अंक कमाएँ", False), ("Earn {xp} points", "{XP} अंक", False), ("Earn {xp} points", "{xp} {xp} अंक", False),
    ("Dashboard", "{xp} extra", False),
])
def test_acceptable_output(source, translated, ok):
    assert acceptable(UiString("k", source), translated) is ok


def test_placeholders_survive_or_the_string_falls_back(me, fake, monkeypatch, session_factory):
    monkeypatch.setattr(ui_strings, "CATALOG", {"earn": UiString("earn", "Earn {xp} points"), "nav.learn": CATALOG["nav.learn"]})
    fake.provider.mode = "mangle"
    body = post(me, language="kn").json()
    assert body["translations"]["earn"] == "Earn {xp} points" and body["fallback_keys"] == ["earn"]
    assert body["translations"]["nav.learn"] == "[kn] Learn"
    fake.provider.mode = "ok"
    assert post(me, language="kn").json()["translations"]["earn"] == "[kn] Earn {xp} points"


def test_non_translatable_strings_are_returned_as_written_and_never_sent(me, fake, monkeypatch):
    monkeypatch.setattr(ui_strings, "CATALOG", {"brand.name": UiString("brand.name", "LingoTrack", translate=False), **CATALOG})
    body = post(me, language="kn").json()
    assert body["translations"]["brand.name"] == "LingoTrack" and "LingoTrack" not in fake.provider.calls[0][0] and body["status"] == "complete"
    only = post(me, language="ta", keys=["brand.name"]).json()
    assert only["status"] == "complete" and only["translations"] == {"brand.name": "LingoTrack"} and len(fake.provider.calls) == 1


def _concurrent_writer(monkeypatch, row):
    """Another writer commits `row` just before our insert (same session: SQLite cannot nest sessions on one connection)."""
    real = translations_module._insert_if_absent

    def racing(db, rows):
        db.add(row)
        db.commit()
        real(db, rows)

    monkeypatch.setattr(translations_module, "_insert_if_absent", racing)


def test_a_human_reviewed_row_is_never_overwritten_by_machine_output(me, fake, session_factory, monkeypatch):
    _concurrent_writer(monkeypatch, TranslationCache(language_code="kn", source_hash=source_hash("Learn"), source_text="Learn", translated_text="HUMAN ಕಲಿಯಿರಿ", origin="manual"))
    body = post(me, language="kn").json()
    assert body["translations"]["nav.learn"] == "HUMAN ಕಲಿಯಿರಿ"  # the stored human text wins over the machine text
    with session_factory() as db:
        row = db.get(TranslationCache, ("kn", source_hash("Learn")))
        assert row.translated_text == "HUMAN ಕಲಿಯಿರಿ" and row.origin == "manual"


def test_a_duplicate_first_insert_does_not_error(me, fake, session_factory, monkeypatch):
    _concurrent_writer(monkeypatch, TranslationCache(language_code="kn", source_hash=source_hash("Dashboard"), source_text="Dashboard", translated_text="[kn] Dashboard"))
    assert post(me, language="kn").status_code == 200 and cache_rows(session_factory, "kn") == len({s.text for s in CATALOG.values()})


# =====================================================================================================
# Rate limiting
# =====================================================================================================

def test_per_user_rate_limit_with_retry_after(client, fake, monkeypatch):
    now = [5000.0]
    monkeypatch.setattr(translations_module, "_clock", lambda: now[0])
    login(client, "alice-token")
    for _ in range(10):
        assert post(client, language="kn").status_code == 200
    blocked = post(client, language="kn")
    assert blocked.status_code == 429 and blocked.json()["detail"] == "Too many translation requests"
    assert 1 <= int(blocked.headers["Retry-After"]) <= 60
    calls = len(fake.provider.calls)
    login(client, "bob-token")  # another user is unaffected
    assert post(client, language="kn").status_code == 200
    login(client, "alice-token")
    now[0] += 61
    assert post(client, language="kn").status_code == 200
    assert calls == 1  # the rate-limited request never reached the provider


def test_cache_hits_count_toward_the_limit(me, fake, monkeypatch):
    now = [1.0]
    monkeypatch.setattr(translations_module, "_clock", lambda: now[0])
    codes = [post(me, language="en").status_code for _ in range(11)]
    assert codes[:10] == [200] * 10 and codes[10] == 429


# =====================================================================================================
# Learning content stays separate; secrets stay secret
# =====================================================================================================

def test_the_catalog_contains_no_learning_content():
    learning = set()
    for unit in UNITS:
        learning |= {w.word.lower() for w in unit.vocabulary} | {w.meaning.lower() for w in unit.vocabulary}
        learning |= {s.text.lower() for s in unit.sentences} | {s.translation.lower() for s in unit.sentences}
        for q in unit.questions:
            learning |= {q.prompt.lower(), (q.hint or "").lower(), (q.explanation or "").lower()} | {o.text.lower() for o in q.options}
    clashes = {s.text for s in CATALOG.values() if s.text.lower() in learning}
    assert not clashes, clashes
    assert len(CATALOG) <= ui_strings.MAX_KEYS and all(k == k.lower() and " " not in k for k in CATALOG)
    assert all(not re.search(r"[ÄÖÜäöüß]", s.text) for s in CATALOG.values())  # no German letters


def test_the_provider_only_ever_receives_catalog_english(me, fake):
    post(me, language="kn")
    post(me, language="hi", keys=["nav.learn", "status.mastered"])
    allowed = {s.text for s in CATALOG.values()}
    assert all(set(texts) <= allowed for texts, _ in fake.provider.calls)


def test_no_credential_or_internal_detail_in_any_response(me, fake):
    fake.provider.mode = "boom"
    responses = [post(me, language="kn"), post(me, language="kn", keys=["bad"]), post(me, language="zz"), post(me, language="en")]
    text = " ".join(r.text for r in responses)
    for forbidden in ("AIza", "secret provider detail", "X-Goog", "translation.googleapis", "Traceback", "api_key"):
        assert forbidden not in text


def test_settings_hide_the_translate_key():
    base = dict(database_url="postgresql://u:p@h/d", google_client_id="c", jwt_secret="x" * 40)
    unset = Settings(_env_file=None, **base).google_translate_api_key
    assert unset is None or unset.get_secret_value() == ""  # the test environment blanks it; either way no provider is built
    settings = Settings(_env_file=None, google_translate_api_key="AIza-secret-123", **base)
    assert "AIza-secret-123" not in repr(settings) and settings.google_translate_api_key.get_secret_value() == "AIza-secret-123"


def test_provider_factory_requires_a_key():
    assert get_translation_provider(SimpleNamespace(google_translate_api_key=None)) is None
    assert get_translation_provider(SimpleNamespace(google_translate_api_key=SimpleNamespace(get_secret_value=lambda: ""))) is None
    configured = get_translation_provider(SimpleNamespace(google_translate_api_key=SimpleNamespace(get_secret_value=lambda: "k")))
    assert isinstance(configured, GoogleTranslateV2Provider)


# =====================================================================================================
# The Google adapter (requests is mocked: no network)
# =====================================================================================================

class FakeResponse:
    def __init__(self, status=200, payload=None, bad_json=False):
        self.status_code, self._payload, self._bad = status, payload, bad_json

    def json(self):
        if self._bad:
            raise ValueError("not json")
        return self._payload


def google_ok(texts):
    return FakeResponse(200, {"data": {"translations": [{"translatedText": f"T:{t}"} for t in texts]}})


def test_adapter_sends_the_key_in_a_header_not_the_url_and_chunks(monkeypatch):
    sent = []

    def fake_post(url, headers=None, json=None, timeout=None, **kw):
        sent.append((url, headers, json, timeout, kw))
        return google_ok(json["q"])

    monkeypatch.setattr(provider_module.requests, "post", fake_post)
    texts = [f"s{i}" for i in range(CHUNK_SIZE * 2 + 5)]
    out = GoogleTranslateV2Provider("SECRET-KEY").translate(texts, "kn")
    assert out == [f"T:{t}" for t in texts] and len(sent) == 3
    for url, headers, body, timeout, kw in sent:
        assert "SECRET-KEY" not in url and "key=" not in url and headers == {"X-Goog-Api-Key": "SECRET-KEY"}
        assert body["source"] == "en" and body["target"] == "kn" and body["format"] == "text" and timeout == provider_module.TIMEOUT_SECONDS
        assert len(body["q"]) <= CHUNK_SIZE


@pytest.mark.parametrize("failure", [
    requests.ConnectionError("https://translation.googleapis.com/?key=SECRET-KEY"), requests.Timeout("slow"),
    FakeResponse(403, {}), FakeResponse(500, {}), FakeResponse(200, bad_json=True), FakeResponse(200, {"data": {}}),
    FakeResponse(200, {"data": {"translations": []}}), FakeResponse(200, {"data": {"translations": [{"nope": 1}]}}),
])
def test_adapter_failures_become_provider_unavailable_without_leaking(monkeypatch, failure):
    def fake_post(*args, **kwargs):
        if isinstance(failure, Exception):
            raise failure
        return failure

    monkeypatch.setattr(provider_module.requests, "post", fake_post)
    with pytest.raises(ProviderUnavailable) as caught:
        GoogleTranslateV2Provider("SECRET-KEY").translate(["Learn"], "kn")
    # no message, and no chained original exception (library errors can contain the URL or headers)
    assert "SECRET-KEY" not in str(caught.value) and caught.value.__cause__ is None
    assert caught.value.__context__ is None or caught.value.__suppress_context__


# =====================================================================================================
# Table constraints and migration 0007
# =====================================================================================================

def test_cache_constraints(session_factory):
    def add(**values):
        row = dict(language_code="kn", source_hash="a" * 64, source_text="x", translated_text="y")
        row.update(values)
        with session_factory() as db:
            db.add(TranslationCache(**row))
            db.commit()

    add()
    for bad in ({}, {"language_code": "en", "source_hash": "b" * 64}, {"origin": "robot", "source_hash": "c" * 64},
                {"language_code": "zz", "source_hash": "d" * 64}):
        with pytest.raises(IntegrityError):
            add(**bad)


def test_0007_sql_is_additive():
    buffer = io.StringIO()
    command.upgrade(_config(buffer), "0006:0007", sql=True)
    statements = [l.strip() for l in buffer.getvalue().splitlines() if l.strip() and not l.strip().startswith("--")]
    sql = "\n".join(statements)
    assert sql.count("CREATE TABLE") == 1 and "CREATE TABLE translation_cache" in sql and "PRIMARY KEY (language_code, source_hash)" in sql
    assert "ON DELETE CASCADE" in sql and "language_code <> 'en'" in sql
    assert not [s for s in statements if s.startswith(("DROP", "DELETE", "TRUNCATE", "INSERT", "ALTER"))]


def test_0007_downgrade_only_drops_its_own_table():
    buffer = io.StringIO()
    command.downgrade(_config(buffer), "0007:0006", sql=True)
    assert buffer.getvalue().count("DROP TABLE") == 1 and "DROP TABLE translation_cache" in buffer.getvalue()


def test_model_and_migration_agree_on_names():
    from sqlalchemy.dialects import postgresql
    from sqlalchemy.schema import CreateTable

    buffer = io.StringIO()
    command.upgrade(_config(buffer), "0006:0007", sql=True)
    migration = set(re.findall(r"CONSTRAINT (\w+)", buffer.getvalue()))
    model = set(re.findall(r"CONSTRAINT (\w+)", str(CreateTable(Base.metadata.tables["translation_cache"]).compile(dialect=postgresql.dialect()))))
    assert model == migration, model ^ migration
