"""Content quality gates for the seeded German A1 course. These run on the seed DATA (no database needed for most)
so a malformed, unreviewed or marker-carrying question cannot ship by accident."""
from pathlib import Path

import pytest
from sqlalchemy import func, select

from app.models.question import Question, QuestionVocabulary
from app.seed.content import SeedError, seed_content, seed_id, validate_all_content
from app.seed.content_data import COURSE, SECTION, UNITS
from app.services.question_rules import validate_question
from tests.content_fixtures import seeded, session_factory  # noqa: F401

REVIEW_DOC = Path(__file__).resolve().parents[2] / ".claude" / "spec" / "content-review.md"
ALL = [(u, i, q) for u in UNITS for i, q in enumerate(u.questions, 1)]
PUBLISHED = [(u, i, q) for u, i, q in ALL if q.is_published]
PRACTICE = [(u, i, q) for u, i, q in PUBLISHED if not q.is_challenge]

# German sentences completed by the reviewed grammar questions that are NOT already unit sentences. Each was reviewed
# (see .claude/spec/content-review.md); adding one here is a deliberate content decision.
REVIEWED_NEW_SENTENCES = {"Du kommst aus Indien.", "Das ist meine Mutter.", "Das ist mein Bruder."}


def completed(q):
    tiles = [o.text for o in sorted((o for o in q.options if o.correct_position is not None), key=lambda o: o.correct_position)]
    out = q.prompt
    for tile in tiles:
        out = out.replace("___", tile, 1)
    return out


def test_every_seeded_question_is_structurally_valid_including_the_media_rules():
    for unit, i, q in ALL:
        assert validate_question(q) == [], (unit.slug, i)
    validate_all_content()


def test_no_learner_facing_text_carries_a_draft_marker():
    for unit, i, q in ALL:
        for text in (q.prompt, q.hint or "", q.explanation or "", *(o.text for o in q.options)):
            assert "draft" not in text.lower() and "todo" not in text.lower() and "tbd" not in text.lower(), (unit.slug, i, text)


def test_every_published_question_has_an_explanation_and_exactly_the_answer_data_its_type_needs():
    for unit, i, q in PUBLISHED:
        assert q.explanation and q.explanation.strip(), (unit.slug, i)
        if q.type in ("multiple_choice", "listening", "image_selection"):
            assert sum(o.is_correct for o in q.options) == 1
        if q.type in ("drag_drop", "sentence_ordering", "fill_blank"):
            assert any(o.correct_position for o in q.options)
        if q.type == "matching":
            assert all(o.match_key and o.side for o in q.options)


def test_media_dependent_questions_are_the_only_unpublished_ones():
    unpublished = [(u.slug, i, q.type) for u, i, q in ALL if not q.is_published]
    assert len(unpublished) == 4 and sorted(t for _, _, t in unpublished) == ["image_selection", "listening", "listening", "listening"]
    for unit, i, q in ALL:
        if not q.is_published:
            assert q.type in ("listening", "image_selection")


def test_the_practice_pool_is_populated_and_every_word_can_be_practised():
    assert len(PRACTICE) == 27
    for unit in UNITS:
        covered = {w for u, _, q in PRACTICE if u is unit for w in q.words}
        assert covered == {v.word for v in unit.vocabulary}, (unit.slug, {v.word for v in unit.vocabulary} - covered)
    types = {q.type for _, _, q in PRACTICE}
    assert {"multiple_choice", "matching", "drag_drop", "sentence_ordering", "fill_blank"} <= types


def test_grammar_practice_exists_and_is_well_formed():
    grammar = [(u, i, q) for u, i, q in PRACTICE if q.type == "fill_blank"]
    assert len(grammar) == 5
    for unit, i, q in grammar:
        correct = [o for o in q.options if o.correct_position is not None]
        distractors = [o for o in q.options if o.correct_position is None]
        assert q.prompt.count("___") == 1 and len(correct) == 1 and len(distractors) >= 2
        assert q.hint and q.hint.strip(), "an English translation is shown as the hint"
        assert correct[0].text not in {d.text for d in distractors} and len({o.text for o in q.options}) == len(q.options)
        assert q.words and set(q.words) <= {v.word for v in unit.vocabulary}
        sentence = completed(q)
        assert sentence in {s.text for s in unit.sentences} | REVIEWED_NEW_SENTENCES, f"unreviewed German: {sentence}"


def test_the_reviewed_new_sentences_are_exactly_the_ones_used():
    used = {completed(q) for u, i, q in PRACTICE if q.type == "fill_blank"}
    assert REVIEWED_NEW_SENTENCES <= used


def test_meaning_questions_agree_with_the_stored_vocabulary_meanings():
    for unit, i, q in PRACTICE:
        if q.type == "multiple_choice" and q.prompt.startswith("What does \"") and len(q.words) == 1:
            meaning = next(v.meaning for v in unit.vocabulary if v.word == q.words[0])
            correct = next(o.text for o in q.options if o.is_correct)
            assert meaning.lower().startswith(correct.lower()) or correct.lower() in meaning.lower(), (unit.slug, i, meaning, correct)


def test_linked_words_exist_in_the_questions_own_unit():
    for unit, i, q in ALL:
        assert set(q.words) <= {v.word for v in unit.vocabulary}, (unit.slug, i)
    with pytest.raises(SeedError):
        import dataclasses
        import app.seed.content as seed_module
        original = seed_module.UNITS
        try:
            bad = dataclasses.replace(UNITS[0], questions=(dataclasses.replace(UNITS[0].questions[0], words=("Familie",)),))  # a word of another unit
            seed_module.UNITS = (bad,)
            validate_all_content()
        finally:
            seed_module.UNITS = original


def test_the_content_review_record_lists_every_reviewed_and_added_question():
    text = REVIEW_DOC.read_text(encoding="utf-8")
    assert "not by a native" in text.lower() and "native-speaker" in text.lower()  # the limitation is stated, not hidden
    added = [(u, i, q) for u, i, q in PRACTICE if i >= 11]  # positions 11+ are the Feature 07 drafts and the grammar questions
    assert len(added) == 15
    for unit, i, q in added:
        if q.type == "fill_blank":
            assert completed(q) in text, (unit.slug, i, completed(q))
        else:
            assert q.prompt in text, (unit.slug, i, q.prompt)


def test_seeding_is_deterministic_and_never_changes_a_publication_flag_it_does_not_own(seeded):
    def snapshot():
        with seeded() as db:
            return sorted((str(q.id), q.is_published, q.explanation) for q in db.scalars(select(Question)))

    before = snapshot()
    with seeded() as db:
        victim = db.get(Question, seed_id("question", COURSE["slug"], SECTION["slug"], "greetings", "11"))
        assert victim.is_published is True  # a reviewed question is published in a fresh database
        victim.is_published = False  # an admin retires it
        db.commit()
        seed_content(db)
        db.commit()
        assert db.get(Question, victim.id).is_published is False  # re-seeding does not republish it
        victim.is_published = True
        db.commit()
    assert snapshot() == before
    with seeded() as db:
        assert db.scalar(select(func.count()).select_from(QuestionVocabulary)) == sum(len(q.words) for u in UNITS for q in u.questions)
