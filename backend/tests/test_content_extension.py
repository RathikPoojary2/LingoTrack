"""Quality gates for the German A1 curriculum extension (sections 2 and 3). Pure data checks, no database needed."""
from pathlib import Path

from app.seed.content import validate_all_content
from app.seed.content_data_more import ALL_UNITS, EXTRA_SECTIONS, HINDI_SENTENCES, HINDI_WORDS
from app.services.question_rules import validate_question

REVIEW_DOC = Path(__file__).resolve().parents[2] / ".claude" / "spec" / "content-review.md"
NEW_UNITS = [u for _, units in EXTRA_SECTIONS for u in units]


def completed(q):
    out = q.prompt
    for tile in (o.text for o in sorted((o for o in q.options if o.correct_position is not None), key=lambda o: o.correct_position)):
        out = out.replace("___", tile, 1)
    return out


def test_the_course_has_ten_units_in_three_sections_with_unique_ordering():
    assert len(ALL_UNITS) == 10 and len(EXTRA_SECTIONS) == 2
    for section, units in EXTRA_SECTIONS:
        assert [u.sort_order for u in units] == list(range(1, len(units) + 1)), section["slug"]
    assert [s["sort_order"] for s, _ in EXTRA_SECTIONS] == [2, 3]
    assert len({u.slug for u in ALL_UNITS}) == 10
    validate_all_content()  # also rejects a vocabulary word that appears in two units


def test_every_new_question_is_valid_published_media_free_and_explained():
    for unit in NEW_UNITS:
        for i, q in enumerate(unit.questions, 1):
            assert validate_question(q) == [], (unit.slug, i)
            assert q.is_published and q.type not in ("listening", "image_selection"), (unit.slug, i)
            assert q.explanation and q.explanation.strip(), (unit.slug, i)
            assert not any(w in " ".join([q.prompt, q.explanation, *(o.text for o in q.options)]).lower() for w in ("todo", "tbd", "draft"))


def test_each_new_unit_is_big_enough_and_every_word_can_be_practised():
    for unit in NEW_UNITS:
        practice = [q for q in unit.questions if not q.is_challenge]
        challenge = [q for q in unit.questions if q.is_challenge]
        assert len(practice) >= 14 and len(challenge) >= 5, unit.slug
        assert 9 <= len(unit.vocabulary) <= 10 and len(unit.sentences) == 5, unit.slug
        assert {w for q in practice for w in q.words} == {v.word for v in unit.vocabulary}, unit.slug
        types = {q.type for q in practice}
        assert {"multiple_choice", "matching", "drag_drop", "sentence_ordering", "fill_blank"} <= types, unit.slug


def test_fill_blank_sentences_are_taught_sentences_with_an_english_hint():
    for unit in NEW_UNITS:
        sentences = {s.text for s in unit.sentences}
        for q in unit.questions:
            if q.type == "fill_blank":
                assert completed(q) in sentences, (unit.slug, completed(q))
                assert q.hint and q.hint.strip()
                assert len(q.options) >= 3


def test_hindi_text_is_devanagari_and_covers_everything():
    assert set(HINDI_WORDS) == {v.word for u in ALL_UNITS for v in u.vocabulary}
    assert set(HINDI_SENTENCES) == {s.text for u in ALL_UNITS for s in u.sentences}
    for text in (*HINDI_WORDS.values(), *HINDI_SENTENCES.values()):
        assert any("\u0900" <= ch <= "\u097f" for ch in text), text


def test_the_review_record_covers_the_new_units_and_states_the_limits():
    text = REVIEW_DOC.read_text(encoding="utf-8")
    for unit in NEW_UNITS:
        assert unit.title in text, unit.title
    assert "native-speaker review" in text.lower()
