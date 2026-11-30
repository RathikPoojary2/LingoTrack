"""Seed content tests (MOCKED: in-memory SQLite; the real Neon database is never touched)."""
from collections import Counter
from dataclasses import replace

import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.models.course import Course, Section, Unit
from app.models.question import Question, QuestionOption
from app.models.vocabulary import Sentence, SentenceTranslation, Vocabulary, VocabularyTranslation
from app.seed.content import SeedError, seed_content, validate_all_content
from app.seed.content_data import UNITS
from app.seed.content_data_more import ALL_UNITS, HINDI_SENTENCES, HINDI_WORDS
from app.services.question_rules import validate_question
from tests.content_fixtures import seeded, session_factory  # noqa: F401

TABLES = (Course, Section, Unit, Vocabulary, VocabularyTranslation, Sentence, SentenceTranslation, Question, QuestionOption)


def counts(factory):
    with factory() as db:
        return {m.__tablename__: db.scalar(select(func.count()).select_from(m)) for m in TABLES}


def test_every_seed_question_passes_the_rules():
    for unit in ALL_UNITS:
        for number, question in enumerate(unit.questions, 1):
            assert validate_question(question) == [], f"{unit.slug} #{number}"
    validate_all_content()


def test_seed_loads_expected_content(seeded):
    totals = counts(seeded)
    assert totals["courses"] == 1 and totals["sections"] == 1 and totals["units"] == 3
    assert totals["vocabulary"] == sum(len(u.vocabulary) for u in UNITS)
    assert totals["vocabulary_translations"] == totals["vocabulary"]  # English meaning for every word
    assert totals["sentences"] == sum(len(u.sentences) for u in UNITS)
    assert totals["questions"] == sum(len(u.questions) for u in UNITS)


def test_every_word_and_sentence_has_a_hindi_meaning_and_nothing_extra():
    words = {v.word for u in ALL_UNITS for v in u.vocabulary}
    sentences = {s.text for u in ALL_UNITS for s in u.sentences}
    assert set(HINDI_WORDS) == words
    assert set(HINDI_SENTENCES) == sentences
    assert all(any("ऀ" <= ch <= "ॿ" for ch in text) for text in (*HINDI_WORDS.values(), *HINDI_SENTENCES.values()))


def test_seed_is_idempotent(seeded):
    before = counts(seeded)
    with seeded() as db:
        summary = seed_content(db)
        db.commit()
    assert counts(seeded) == before
    assert not [k for k in summary if k.endswith(".created") or k.endswith(".updated")], summary


def test_seed_ids_are_stable_across_runs(seeded):
    def snapshot():
        with seeded() as db:
            return sorted(str(i) for i in db.scalars(select(QuestionOption.id)))

    first = snapshot()
    with seeded() as db:
        seed_content(db)
        db.commit()
    assert snapshot() == first


def test_unit_sizes_match_the_spec(seeded):
    for unit in ALL_UNITS:
        assert 5 <= len(unit.vocabulary) <= 10, unit.slug
        assert len(unit.sentences) >= 5, unit.slug
        published_challenge = [q for q in unit.questions if q.is_challenge and q.is_published]
        assert len(published_challenge) >= 5, unit.slug


def test_seed_covers_every_exercise_type():
    types = {q.type for u in ALL_UNITS for q in u.questions}
    assert types == {"multiple_choice", "image_selection", "listening", "drag_drop", "sentence_ordering", "fill_blank", "matching"}


def test_assets_are_empty_and_media_questions_unpublished(seeded):
    with seeded() as db:
        assert db.scalar(select(func.count()).select_from(Vocabulary).where(Vocabulary.image_ref.is_not(None))) == 0
        assert db.scalar(select(func.count()).select_from(Vocabulary).where(Vocabulary.audio_ref.is_not(None))) == 0
        media_types = db.scalars(select(Question).where(Question.type.in_(["listening", "image_selection"])))
        assert all(not q.is_published for q in media_types)


def test_default_pass_threshold_is_70(seeded):
    with seeded() as db:
        assert set(db.scalars(select(Unit.pass_threshold_percent))) == {70}


def test_reseed_keeps_admin_tuned_pass_threshold(seeded):
    with seeded() as db:
        unit = db.scalar(select(Unit).where(Unit.slug == "greetings"))
        unit.pass_threshold_percent = 85
        db.commit()
    with seeded() as db:
        seed_content(db)
        db.commit()
        assert db.scalar(select(Unit.pass_threshold_percent).where(Unit.slug == "greetings")) == 85


def test_reseed_restores_edited_content_and_removes_stale_options(seeded):
    with seeded() as db:
        question = db.scalar(select(Question).where(Question.prompt == 'What does "Danke" mean?'))
        question.prompt = "tampered"
        db.add(QuestionOption(question_id=question.id, text="stale extra option"))
        db.commit()
    with seeded() as db:
        seed_content(db)
        db.commit()
        assert db.scalar(select(func.count()).select_from(Question).where(Question.prompt == 'What does "Danke" mean?')) == 1
        assert db.scalar(select(func.count()).select_from(QuestionOption).where(QuestionOption.text == "stale extra option")) == 0


def test_seed_refuses_to_run_without_languages(session_factory):
    from app.models.language import Language

    with session_factory() as db:
        db.query(Language).delete()
        db.commit()
        with pytest.raises(SeedError):
            seed_content(db)


def test_english_meanings_only(seeded):
    with seeded() as db:
        assert set(db.scalars(select(VocabularyTranslation.language_code))) == {"en"}
        assert set(db.scalars(select(SentenceTranslation.language_code))) == {"en"}


def test_database_rejects_out_of_range_pass_threshold(seeded):
    with seeded() as db:
        unit = db.scalar(select(Unit))
        unit.pass_threshold_percent = 0
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()
        unit = db.scalar(select(Unit))
        unit.pass_threshold_percent = 101
        with pytest.raises(IntegrityError):
            db.commit()


def test_reseed_never_overwrites_admin_owned_fields(seeded):
    """Publication flags, media references and thresholds belong to admins once a row exists."""
    with seeded() as db:
        unit = db.scalar(select(Unit).where(Unit.slug == "greetings"))
        unit.is_published = False
        unit.pass_threshold_percent = 85
        unit.illustration_ref = "img/greetings.png"
        listening = db.scalar(select(Question).where(Question.type == "listening", Question.unit_id == unit.id))
        listening.prompt_audio_ref = "audio/danke.mp3"
        listening.is_published = True
        option = db.scalar(select(QuestionOption).where(QuestionOption.question_id == listening.id))
        option.audio_ref = "audio/option.mp3"
        db.scalar(select(Vocabulary).where(Vocabulary.unit_id == unit.id, Vocabulary.sort_order == 1)).image_ref = "img/hallo.png"
        db.scalar(select(Course)).is_published = False
        db.scalar(select(Section)).is_published = False
        db.commit()

    with seeded() as db:
        seed_content(db)
        db.commit()

    with seeded() as db:
        unit = db.scalar(select(Unit).where(Unit.slug == "greetings"))
        listening = db.scalar(select(Question).where(Question.type == "listening", Question.unit_id == unit.id))
        assert unit.is_published is False
        assert unit.pass_threshold_percent == 85
        assert unit.illustration_ref == "img/greetings.png"
        assert listening.prompt_audio_ref == "audio/danke.mp3"
        assert listening.is_published is True
        kept = db.scalar(
            select(func.count()).select_from(QuestionOption).where(
                QuestionOption.question_id == listening.id, QuestionOption.audio_ref == "audio/option.mp3"
            )
        )
        assert kept == 1
        assert db.scalar(select(Vocabulary.image_ref).where(Vocabulary.unit_id == unit.id, Vocabulary.sort_order == 1)) == "img/hallo.png"
        assert db.scalar(select(Course.is_published)) is False
        assert db.scalar(select(Section.is_published)) is False


def test_seed_refuses_published_listening_question_without_audio(session_factory, monkeypatch):
    """A listening question flagged published but lacking audio must abort the seed before writing anything."""
    import app.seed.content as seed_module

    greetings = UNITS[0]
    bad = replace(next(q for q in greetings.questions if q.type == "listening"), is_published=True)
    bad_unit = replace(greetings, questions=tuple(bad if q.type == "listening" else q for q in greetings.questions))
    monkeypatch.setattr(seed_module, "UNITS", (bad_unit, *UNITS[1:]))

    with session_factory() as db:
        with pytest.raises(SeedError, match="listening"):
            seed_module.seed_content(db)
        db.rollback()
    assert counts(session_factory)["courses"] == 0


def test_seed_refuses_published_image_question_without_images(session_factory, monkeypatch):
    import app.seed.content as seed_module

    family = UNITS[2]
    bad = replace(next(q for q in family.questions if q.type == "image_selection"), is_published=True)
    bad_unit = replace(family, questions=tuple(bad if q.type == "image_selection" else q for q in family.questions))
    monkeypatch.setattr(seed_module, "UNITS", (*UNITS[:2], bad_unit))

    with session_factory() as db:
        with pytest.raises(SeedError, match="image"):
            seed_module.seed_content(db)
        db.rollback()
    assert counts(session_factory)["courses"] == 0
