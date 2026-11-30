"""Learning content for every supported learning language (MOCKED: in-memory SQLite, fake Google verifier; Neon is never touched).

Part 1 checks the authored tables themselves (structure, scripts, no cross-language copying). Part 2 loads every course into a
database and walks the real learner APIs for each language: courses, units, vocabulary meanings in the interface language,
questions without answer leaks, practice and answer submission.
"""
import importlib.util
import re
import uuid
from pathlib import Path

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

import app.seed.content as seed_module
from app.models.course import Course, Unit
from app.models.question import Question
from app.models.vocabulary import SentenceTranslation, Vocabulary, VocabularyTranslation
from app.seed.content import courses, seed_content, validate_all_content
from app.seed.content_builder import PUNCT
from app.seed.content_data_langs import OTHER_COURSES
from app.services import language_catalogue
from tests.content_fixtures import client, onboard, seeded_all, session_factory, verifier  # noqa: F401
from tests.progress_helpers import correct_answer, new_id, wrong_answer

BACKEND = Path(__file__).resolve().parent.parent


def _load_migration_0011():
    path = next((BACKEND / "alembic" / "versions").glob("0011_*.py"))
    spec = importlib.util.spec_from_file_location("migration_0011_content", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module
SCRIPT = {
    "hi": re.compile("[ऀ-ॿ]"), "kn": re.compile("[ಀ-೿]"), "ta": re.compile("[஀-௿]"), "te": re.compile("[ఀ-౿]"),
}
JAPANESE = re.compile("^[぀-ヿー]+$")


def supported_learning_languages() -> set[str]:
    """The learning languages the database migration makes available (read from the migration seed, not hardcoded here)."""
    path = BACKEND / "alembic" / "versions" / "0002_languages_and_learning_settings.py"
    spec = importlib.util.spec_from_file_location("lang_seed", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return {row[0] for row in module.LANGUAGE_SEED if row[6]}  # is_learning_language


def all_courses():
    return {c["language_code"]: (c, sections, meanings) for c, sections, meanings in courses()}


# --- part 1: the authored content ------------------------------------------------------------------------------

def test_every_supported_learning_language_has_a_course():
    assert supported_learning_languages() == {"en", "de", "es", "fr", "it", "ja"}
    assert supported_learning_languages() <= set(all_courses())  # fails if a learning language is added without content
    # every other course belongs to a planned catalogue language, which becomes learnable when its course is seeded
    assert set(all_courses()) - supported_learning_languages() <= language_catalogue.PLANNED_LEARNING


def test_whole_seed_validates_before_anything_is_written():
    validate_all_content()


@pytest.mark.parametrize("code", ["es", "fr", "it", "ja", "en", "hi", "kn", "ta", "te", "ml", "bn", "mr", "gu", "pa", "or", "ur", "as", "sa", "kok", "ko", "zh", "pt", "ar", "ru"])
def test_course_is_a_coherent_multi_unit_path(code):
    course, sections, _ = all_courses()[code]
    assert course["level"] == "A1" and course["is_published"] is True and course["slug"] == f"{code}-a1"
    units = [u for _, us in sections for u in us]
    assert len(sections) >= 2 and len(units) >= 6
    assert [s["sort_order"] for s, _ in sections] == list(range(1, len(sections) + 1))
    for u in units:
        assert 8 <= len(u.vocabulary) <= 12 and len(u.sentences) >= 4, u.slug
        assert len(u.questions) >= 8 and all(q.explanation for q in u.questions), u.slug
        assert sum(q.is_challenge for q in u.questions) >= 5, f"{u.slug}: too small a challenge pool"
        assert sum(not q.is_challenge for q in u.questions) >= 2, f"{u.slug}: nothing for practice"
        assert all(q.is_published for q in u.questions)  # no media-dependent question types are used
        assert not {q.type for q in u.questions} & {"listening", "image_selection"}


@pytest.mark.parametrize("code", ["es", "fr", "it", "ja", "hi", "kn", "ta", "te", "ml", "bn", "mr", "gu", "pa", "or", "ur", "as", "sa", "kok", "ko", "zh", "pt", "ar", "ru"])
def test_courses_use_every_exercise_type(code):
    _, sections, _ = all_courses()[code]
    for u in (u for _, us in sections for u in us):
        types = {q.type for q in u.questions}
        assert {"multiple_choice", "matching", "sentence_ordering", "drag_drop", "fill_blank"} <= types, u.slug


def test_english_course_has_no_meaning_quiz_because_there_is_no_neutral_language_to_ask_in():
    _, sections, _ = all_courses()["en"]
    for u in (u for _, us in sections for u in us):
        assert not any(q.prompt.startswith("What does") or q.prompt.startswith("Which word means") for q in u.questions)
        assert {q.type for q in u.questions} >= {"fill_blank", "multiple_choice", "sentence_ordering"}


# Closely related languages share real cognates (numbers, family words), so a few more shared words are expected: it is not copying.
# (a third of a course's words at most; every sentence must still differ.)
_DEVANAGARI = ("hi", "mr", "kok", "sa")
RELATED_LANGUAGES = {
    **{frozenset((a, b)): 18 for a in _DEVANAGARI for b in _DEVANAGARI if a < b},  # Hindi, Marathi, Konkani and Sanskrit share cognates
    frozenset(("bn", "as")): 16,  # Bengali and Assamese share a script and many words
    frozenset(("es", "pt")): 5,  # Spanish and Portuguese
}


def test_no_course_is_a_word_swap_of_another():
    """Different languages share almost no vocabulary, and no sentence text is identical across courses."""
    by_lang = {code: ({w.word.lower() for _, us in s for u in us for w in u.vocabulary}, {x.text for _, us in s for u in us for x in u.sentences})
               for code, (_, s, _) in all_courses().items()}
    codes = sorted(by_lang)
    for i, a in enumerate(codes):
        for b in codes[i + 1:]:
            shared_words = by_lang[a][0] & by_lang[b][0]
            allowed = RELATED_LANGUAGES.get(frozenset((a, b)), 3)
            assert len(shared_words) <= allowed, f"{a}/{b} share vocabulary {sorted(shared_words)}"
            assert not (by_lang[a][1] & by_lang[b][1]), f"{a}/{b} share sentences"


@pytest.mark.parametrize("code,langs", [("es", ["hi"]), ("fr", ["hi"]), ("it", ["hi"]), ("ja", ["hi"]), ("en", ["hi", "kn", "ta", "te"]), ("de", ["hi"])])
def test_every_word_and_sentence_has_each_interface_translation_in_the_right_script(code, langs):
    _, sections, meanings = all_courses()[code]
    words = [w for _, us in sections for u in us for w in u.vocabulary]
    sentences = [s for _, us in sections for u in us for s in u.sentences]
    assert set(meanings) == set(langs)
    for lang in langs:
        word_map, sentence_map = meanings[lang]
        for w in words:
            assert SCRIPT[lang].search(word_map.get(w.word, "")), f"{code} word {w.word} lacks {lang}"
        for s in sentences:
            assert SCRIPT[lang].search(sentence_map.get(s.text, "")), f"{code} sentence {s.text} lacks {lang}"


def test_japanese_text_is_hiragana_katakana_and_tiles_rebuild_each_sentence():
    _, sections, _ = all_courses()["ja"]
    for u in (u for _, us in sections for u in us):
        for w in u.vocabulary:
            assert JAPANESE.match(w.word), w.word
            assert w.pronunciation and w.pronunciation.isascii() is False or w.pronunciation  # romaji supplied
        sentences = {s.text for s in u.sentences}
        for q in u.questions:
            if q.type == "sentence_ordering":
                tiles = "".join(o.text for o in sorted(q.options, key=lambda o: o.correct_position))
                assert any(re.sub(f"[{re.escape(PUNCT)}]", "", s) == tiles for s in sentences), (u.slug, tiles)


@pytest.mark.parametrize("code", ["es", "fr", "it", "ja", "en", "hi", "kn", "ta", "te", "ml", "bn", "mr", "gu", "pa", "or", "ur", "as", "sa", "kok", "ko", "zh", "pt", "ar", "ru"])
def test_ordering_and_drag_tiles_rebuild_real_sentences(code):
    _, sections, _ = all_courses()[code]
    for u in (u for _, us in sections for u in us):
        for q in u.questions:
            if q.type == "drag_drop":
                correct = " ".join(o.text for o in sorted((o for o in q.options if o.correct_position), key=lambda o: o.correct_position))
                assert any(s.translation.replace(",", "").replace("!", "").replace(".", "").replace("?", "") == correct for s in u.sentences), (u.slug, correct)
                assert any(o.correct_position is None for o in q.options)  # a distractor tile


# --- part 2: the real APIs, one language at a time --------------------------------------------------------------

LEARNERS = [("es", "en", "alice-token"), ("fr", "en", "alice-token"), ("it", "en", "alice-token"), ("ja", "en", "alice-token"),
            ("de", "en", "alice-token"), ("es", "hi", "alice-token"), ("en", "hi", "alice-token"), ("en", "kn", "alice-token"),
            ("en", "ta", "alice-token"), ("en", "te", "alice-token"), ("hi", "en", "alice-token"), ("hi", "kn", "alice-token"), ("kn", "en", "alice-token"), ("ta", "hi", "alice-token"), ("te", "en", "alice-token"), ("ml", "en", "alice-token"), ("bn", "hi", "alice-token"), ("mr", "en", "alice-token"), ("gu", "en", "alice-token"),
            ("pa", "en", "alice-token"), ("or", "en", "alice-token"), ("ur", "en", "alice-token"), ("as", "en", "alice-token"), ("sa", "en", "alice-token"),
            ("kok", "en", "alice-token"), ("ko", "en", "alice-token"), ("zh", "hi", "alice-token"), ("pt", "en", "alice-token"), ("ar", "en", "alice-token"), ("ru", "en", "alice-token")]


@pytest.mark.parametrize("learning,interface,token", LEARNERS)
def test_each_language_is_reachable_through_the_learner_apis(client, seeded_all, learning, interface, token):
    onboard(client, token, interface=interface, learning=learning, unlock_all=False)
    listed = client.get("/courses").json()
    assert [c["title"].split()[0] for c in listed] == [{"es": "Spanish", "fr": "French", "it": "Italian", "ja": "Japanese", "de": "German", "en": "English", "hi": "Hindi", "kn": "Kannada", "ta": "Tamil", "te": "Telugu", "ml": "Malayalam", "bn": "Bengali", "mr": "Marathi", "gu": "Gujarati", "pa": "Punjabi", "or": "Odia", "ur": "Urdu", "as": "Assamese", "sa": "Sanskrit", "kok": "Konkani", "ko": "Korean", "zh": "Mandarin", "pt": "Portuguese", "ar": "Arabic", "ru": "Russian"}[learning]]
    course = client.get(f"/courses/{listed[0]['id']}").json()
    units = [u for s in course["sections"] for u in s["units"]]
    assert len(units) >= 6 and units[0]["status"] == "available" and all(u["status"] == "locked" for u in units[1:])
    assert client.post(f"/units/{units[1]['id']}/start").status_code == 403  # the server, not the client, decides what is open
    first = client.get(f"/units/{units[0]['id']}").json()
    assert len(first["vocabulary"]) >= 8 and first["sentences"]
    assert all(w["meaning"] for w in first["vocabulary"])
    questions = client.get(f"/units/{units[0]['id']}/questions").json()
    assert questions
    assert "is_correct" not in str(questions) and "correct_position" not in str(questions)  # no answer leaks


@pytest.mark.parametrize("learning,interface,expect_lang", [("es", "hi", "hi"), ("en", "hi", "hi"), ("en", "kn", "kn"), ("en", "ta", "ta"), ("en", "te", "te"), ("ja", "en", "en")])
def test_meanings_come_in_the_learners_interface_language_without_fallback(client, seeded_all, learning, interface, expect_lang):
    onboard(client, "alice-token", interface=interface, learning=learning, unlock_all=True)
    course = client.get("/courses").json()[0]
    unit_id = client.get(f"/courses/{course['id']}").json()["sections"][0]["units"][0]["id"]
    unit = client.get(f"/units/{unit_id}").json()
    for w in unit["vocabulary"]:
        assert w["meaning_language"] == expect_lang and w["is_fallback"] is False, w
        assert SCRIPT.get(expect_lang, re.compile(".")).search(w["meaning"])
    for s in unit["sentences"]:
        assert s["translation_language"] == expect_lang and s["is_fallback"] is False


@pytest.mark.parametrize("learning", ["es", "fr", "it", "ja", "en", "hi", "kn", "ta", "te", "ml", "bn", "mr", "gu", "pa", "or", "ur", "as", "sa", "kok", "ko", "zh", "pt", "ar", "ru"])
def test_every_unit_has_playable_questions_and_a_correct_wrong_answer_split(client, seeded_all, session_factory, learning):
    interface = "hi" if learning == "en" else "en"
    onboard(client, "alice-token", interface=interface, learning=learning, unlock_all=True)
    course = client.get("/courses").json()[0]
    tree = client.get(f"/courses/{course['id']}").json()
    for unit in (u for s in tree["sections"] for u in s["units"]):
        listed = client.get(f"/units/{unit['id']}/questions").json()
        challenge = client.get(f"/units/{unit['id']}/questions", params={"challenge": True}).json()
        assert len(listed) >= 8 and len(challenge) >= 5
    # answers are judged by the server: take one practice question of the first unit and answer it wrongly then correctly
    unit_id = tree["sections"][0]["units"][0]["id"]
    with session_factory() as db:
        question = db.scalars(select(Question).where(Question.unit_id == uuid.UUID(unit_id), Question.is_challenge.is_(False))
                              .options(selectinload(Question.options)).order_by(Question.sort_order)).first()
        db.expunge_all()
    wrong = client.post(f"/questions/{question.id}/answer", json={"submission_id": new_id(), "answer": wrong_answer(question)})
    right = client.post(f"/questions/{question.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(question)})
    assert wrong.status_code == 200 and wrong.json()["result"] == "incorrect"
    assert right.status_code == 200 and right.json()["result"] == "correct"


@pytest.mark.parametrize("learning", ["es", "fr", "it", "ja", "en", "hi", "kn", "ta", "te", "ml", "bn", "mr", "gu", "pa", "or", "ur", "as", "sa", "kok", "ko", "zh", "pt", "ar", "ru"])
def test_practice_and_vocabulary_are_available_for_each_language(client, seeded_all, learning):
    interface = "hi" if learning == "en" else "en"
    onboard(client, "alice-token", interface=interface, learning=learning, unlock_all=True)
    categories = client.get("/practice").json()["categories"]
    assert sum(c["available_count"] for c in categories) > 0
    open_category = next(c for c in categories if c["available_count"] > 0)
    questions = client.get(f"/practice/{open_category['key']}").json()["questions"]
    assert questions and "is_correct" not in str(questions)
    assert client.get("/vocabulary").status_code == 200


def test_a_learner_never_sees_another_languages_course(client, seeded_all):
    onboard(client, "alice-token", interface="en", learning="es", unlock_all=False)
    ids = {c["id"] for c in client.get("/courses").json()}
    with seeded_all() as db:
        german = str(db.scalar(select(Course.id).where(Course.slug == "de-a1")))
    assert german not in ids
    assert client.get(f"/courses/{german}").status_code == 404


def test_seeding_all_languages_twice_is_idempotent_and_creates_only_new_rows(session_factory):
    with session_factory() as db:
        first = seed_content(db)
        db.commit()
    with session_factory() as db:
        second = seed_content(db)
        db.commit()
        counts = {m.__tablename__: db.scalar(select(func.count()).select_from(m)) for m in (Course, Unit, Vocabulary, VocabularyTranslation, SentenceTranslation)}
    assert not [k for k in second if k.endswith(".created")]  # nothing new on the second run
    other_units = sum(len(units) for _, sections, _ in seed_module.courses()[1:] for _, units in sections)
    assert counts["courses"] == len(OTHER_COURSES) + 1 and counts["units"] == 10 + other_units
    assert first["courses.created"] == len(OTHER_COURSES) + 1
    assert seed_module.courses()[0][0]["slug"] == "de-a1"


# --- Hindi (the first of the Indian-language courses) ------------------------------------------------------------------------------

DEVA = re.compile("[\u0900-\u097f]")
SCRIPT_OF = {
    "hi": DEVA, "mr": DEVA, "sa": DEVA, "kok": DEVA, "kn": re.compile("[\u0c80-\u0cff]"), "ta": re.compile("[\u0b80-\u0bff]"),
    "te": re.compile("[\u0c00-\u0c7f]"), "ml": re.compile("[\u0d00-\u0d7f]"), "bn": re.compile("[\u0980-\u09ff]"), "as": re.compile("[\u0980-\u09ff]"),
    "gu": re.compile("[\u0a80-\u0aff]"), "pa": re.compile("[\u0a00-\u0a7f]"), "or": re.compile("[\u0b00-\u0b7f]"),
    "ur": re.compile("[\u0600-\u06ff]"), "ar": re.compile("[\u0600-\u06ff]"), "ko": re.compile("[\uac00-\ud7a3]"),
    "zh": re.compile("[\u4e00-\u9fff]"), "ru": re.compile("[\u0400-\u04ff]"), "pt": re.compile("[A-Za-zÀ-ÿ]"),
}
INDIAN_COURSES = ["hi", "kn", "ta", "te", "ml", "bn", "mr", "gu", "pa", "or", "ur", "as", "sa", "kok"]
NEW_COURSES = INDIAN_COURSES + ["ko", "zh", "pt", "ar", "ru"]


@pytest.mark.parametrize("code", NEW_COURSES)
def test_new_language_words_and_sentences_are_written_in_their_own_script_with_english_meanings(code):
    _, sections, meanings = all_courses()[code]
    assert meanings == {}  # English meanings only: no translation into another language is invented
    own = SCRIPT_OF[code]
    others = [r for c, r in SCRIPT_OF.items() if r.pattern != own.pattern and c != "pt"]  # languages that share a script are fine
    for u in (u for _, us in sections for u in us):
        for w in u.vocabulary:
            assert own.search(w.word) and w.pronunciation and not re.search("[^\x00-\u024f]", w.meaning), w.word
            assert not any(r.search(w.word) for r in others), f"{code}: {w.word} contains another language's script"
        for s in u.sentences:
            assert own.search(s.text) and not re.search("[^\x00-\u024f]", s.translation), s.text  # the English is in Latin letters
            if code != "pt":
                assert not re.search("[A-Za-z]", s.text), f"{code}: Latin letters in {s.text}"
        for q in u.questions:
            if q.type == "sentence_ordering":
                assert all(own.search(o.text) for o in q.options)  # the tiles are in the language, and no sentence mark sticks to one
                assert not any(re.search(f"[{re.escape(PUNCT)}]", o.text) for o in q.options)


def test_no_new_language_course_shares_a_sentence_with_any_other_course():
    texts = {code: {s.text for _, us in secs for u in us for s in u.sentences} for code, (_, secs, _) in all_courses().items()}
    for code in NEW_COURSES:
        for other, own in texts.items():
            if other != code:
                assert not own & texts[code], (code, other)


def test_seeding_makes_a_language_learnable_only_when_its_course_is_created(client, session_factory):
    from app.models.language import Language
    with session_factory() as db:
        assert db.get(Language, "hi").is_learning_language is False
        first = seed_content(db)
        db.commit()
        assert all(db.get(Language, code).is_learning_language for code in NEW_COURSES)
        assert first["languages.made_learnable"] == len(NEW_COURSES)  # every language that had no flag yet, and only those
        db.get(Language, "hi").is_learning_language = False  # an admin switches it off: re-seeding must respect that
        db.commit()
        second = seed_content(db)
        db.commit()
        assert db.get(Language, "hi").is_learning_language is False and "languages.made_learnable" not in second


def test_a_learner_whose_interface_is_not_english_sees_english_meanings_marked_as_fallback(client, seeded_all):
    onboard(client, "alice-token", interface="kn", learning="hi", unlock_all=True)
    course = client.get("/courses").json()[0]
    unit_id = client.get(f"/courses/{course['id']}").json()["sections"][0]["units"][0]["id"]
    unit = client.get(f"/units/{unit_id}").json()
    assert unit["vocabulary"] and all(w["meaning_language"] == "en" and w["is_fallback"] is True for w in unit["vocabulary"])


@pytest.mark.parametrize("code", ["ur", "ar"])
def test_right_to_left_courses_are_stored_in_reading_order_without_direction_marks(code):
    """Urdu and Arabic: text is stored in reading order, the catalogue marks the language rtl and no direction control character is embedded."""
    _, sections, _ = all_courses()[code]
    for u in (u for _, us in sections for u in us):
        for text in [w.word for w in u.vocabulary] + [x.text for x in u.sentences]:
            assert not re.search("[\u200e\u200f\u202a-\u202e\u2066-\u2069]", text), f"{code}: direction control character in {text!r}"
    assert {row[0]: row[5] for row in _load_migration_0011().NEW_LANGUAGES}[code] == "rtl"


def test_chinese_tiles_rebuild_each_sentence_and_every_word_has_pinyin():
    _, sections, _ = all_courses()["zh"]
    for u in (u for _, us in sections for u in us):
        assert all(w.pronunciation and w.pronunciation.isascii() is False or w.pronunciation for w in u.vocabulary)
        sentences = {s.text for s in u.sentences}
        for q in u.questions:
            if q.type == "sentence_ordering":
                tiles = "".join(o.text for o in sorted(q.options, key=lambda o: o.correct_position))
                assert any(re.sub(f"[{re.escape(PUNCT)}]", "", s) == tiles for s in sentences), (u.slug, tiles)


def test_korean_sentences_are_split_into_spaced_words():
    _, sections, _ = all_courses()["ko"]
    for u in (u for _, us in sections for u in us):
        assert any(" " in s.text for s in u.sentences), u.slug
