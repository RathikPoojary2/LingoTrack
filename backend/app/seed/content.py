"""Idempotent loader for the initial course content.

Run from the backend folder after the migrations have been applied:

    python -m app.seed.content

Safe to run repeatedly: rows get deterministic IDs (UUIDv5 of their natural key), so a second run
updates in place and creates nothing new.

Ownership rules:
  * The seed file owns the learning text (words, sentences, prompts, options, explanations).
  * Question-to-word links (question_vocabulary) are only ever added: a re-run never removes a link an admin added.
  * Admins own publication flags, media/illustration references and the pass threshold. Those are only
    set when a row is first created and are never overwritten by a later run, so re-seeding cannot
    republish hidden content, unpublish content, or wipe audio/image references.
"""
import uuid
from collections import Counter

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models.achievement import Achievement
from app.models.course import Course, Section, Unit
from app.models.language import Language
from app.models.question import Question, QuestionOption, QuestionVocabulary
from app.models.vocabulary import Sentence, SentenceTranslation, Vocabulary, VocabularyTranslation
from app.seed.achievements_data import ACHIEVEMENTS
from app.seed.content_data import COURSE, SECTION, UNITS
from app.seed.content_data_langs import OTHER_COURSES
from app.seed.content_data_more import EXTRA_MEANINGS, EXTRA_SECTIONS
from app.services.question_rules import assert_valid

NAMESPACE = uuid.UUID("6f1c2f0e-5a4b-4c1e-9d3a-2b7e8a9c0d11")
MEANING_LANGUAGE = "en"


class SeedError(RuntimeError):
    pass


def seed_id(*parts: str) -> uuid.UUID:
    return uuid.uuid5(NAMESPACE, "/".join(parts))


def _upsert(db: Session, model, key, values: dict, summary: Counter, insert_only: dict | None = None):
    """Create or update one row; count it as created / updated / unchanged."""
    row = db.get(model, key)
    if row is None:
        row = model(**values, **(insert_only or {}))
        db.add(row)
        summary[f"{model.__tablename__}.created"] += 1
        return row
    changed = False
    for name, value in values.items():
        if getattr(row, name) != value:
            setattr(row, name, value)
            changed = True
    summary[f"{model.__tablename__}.{'updated' if changed else 'unchanged'}"] += 1
    return row


def curriculum() -> list[tuple[dict, tuple]]:
    """(section settings, units) in learning order. Evaluated per call so tests can patch UNITS."""
    return [(SECTION, UNITS), *EXTRA_SECTIONS]


def courses() -> list[tuple[dict, list, dict]]:
    """Every course to seed as (course settings, curriculum, extra-language meanings). German first; its ids never change."""
    return [(COURSE, curriculum(), EXTRA_MEANINGS), *((b.course, b.curriculum, b.meanings) for b in OTHER_COURSES)]


def validate_all_content() -> None:
    """Fail before writing anything if any question is malformed, a word repeats inside a course or a course slug repeats."""
    slugs = [course["slug"] for course, _, _ in courses()]
    if len(slugs) != len(set(slugs)):
        raise SeedError("course slugs must be unique")
    for course, sections, _ in courses():
        seen_words: set[str] = set()
        for _, units in sections:
            for unit in units:
                for word in unit.vocabulary:
                    if word.word in seen_words:
                        raise SeedError(f"{course['slug']}: vocabulary word '{word.word}' appears in more than one unit")
                    seen_words.add(word.word)
        for unit in (u for _, units in sections for u in units):
            unit_words = {word.word for word in unit.vocabulary}
            for number, spec in enumerate(unit.questions, 1):
                try:
                    assert_valid(spec)
                except ValueError as exc:
                    raise SeedError(f"{course['slug']}/{unit.slug} question {number}: {exc}") from exc
                unknown = [w for w in spec.words if w not in unit_words]
                if unknown or len(set(spec.words)) != len(spec.words):
                    raise SeedError(f"{course['slug']}/{unit.slug} question {number}: words must be unique vocabulary words of this unit (got {list(spec.words)})")


def seed_content(db: Session) -> Counter:
    validate_all_content()

    wanted = {MEANING_LANGUAGE}
    for course, _, meanings in courses():
        wanted |= {course["language_code"], *meanings}
    codes = set(db.scalars(select(Language.code).where(Language.code.in_(wanted))))
    if codes != wanted:
        raise SeedError(f"Languages are missing ({sorted(wanted - codes)}); apply the database migrations first (alembic upgrade head).")

    summary: Counter = Counter()
    for course, sections, meanings in courses():
        _seed_course(db, course, sections, meanings, summary)

    for spec in ACHIEVEMENTS:
        achievement_id = seed_id("achievement", spec.code)
        _upsert(
            db, Achievement, achievement_id,
            {"id": achievement_id, "code": spec.code, "name": spec.name, "description": spec.description,
             "metric": spec.metric, "threshold": spec.threshold, "icon": spec.icon, "sort_order": spec.sort_order},
            summary,
            insert_only={"is_active": True},  # admins own activation
        )
    db.flush()

    return summary


def _seed_course(db: Session, course: dict, sections: list, meanings: dict, summary: Counter) -> None:
    """Write one course with its sections, units, words, sentences, questions and extra-language meanings (insert-only publication flags)."""
    course_id = seed_id("course", course["slug"])
    first_time = db.get(Course, course_id) is None
    course_values = {k: v for k, v in course.items() if k != "is_published"}
    _upsert(db, Course, course_id, {"id": course_id, **course_values}, summary,
            insert_only={"is_published": course["is_published"]})
    if first_time and course["is_published"]:
        # A language becomes learnable at the moment its lessons exist, never before. Only when the course is first created: after that
        # the admins own the flag, so re-seeding never switches a language back on that an admin turned off.
        language = db.get(Language, course["language_code"])
        if language is not None and language.is_active and not language.is_learning_language:
            language.is_learning_language = True
            summary["languages.made_learnable"] += 1

    for section, section_units in sections:
        section_id = seed_id("section", course["slug"], section["slug"])
        section_values = {k: v for k, v in section.items() if k != "is_published"}
        _upsert(db, Section, section_id, {"id": section_id, "course_id": course_id, **section_values}, summary,
                insert_only={"is_published": section["is_published"]})
        db.flush()

        for unit in section_units:
            unit_key = (course["slug"], section["slug"], unit.slug)
            unit_id = seed_id("unit", *unit_key)
            _upsert(
                db, Unit, unit_id,
                {
                    "id": unit_id, "section_id": section_id, "slug": unit.slug, "title": unit.title, "goal": unit.goal,
                    "intro": unit.intro, "sort_order": unit.sort_order,
                },
                summary,
                insert_only={"pass_threshold_percent": 70, "is_published": True},
            )
            db.flush()

            for order, word in enumerate(unit.vocabulary, 1):
                word_id = seed_id("vocabulary", *unit_key, word.word)
                _upsert(db, Vocabulary, word_id,
                        {"id": word_id, "unit_id": unit_id, "word": word.word, "pronunciation": word.pronunciation,
                         "sort_order": order}, summary)
                db.flush()
                _upsert(db, VocabularyTranslation, (word_id, MEANING_LANGUAGE),
                        {"vocabulary_id": word_id, "language_code": MEANING_LANGUAGE, "meaning": word.meaning}, summary)
                for lang, (hi_words, _) in meanings.items():
                    if word.word in hi_words:
                        _upsert(db, VocabularyTranslation, (word_id, lang),
                                {"vocabulary_id": word_id, "language_code": lang, "meaning": hi_words[word.word]}, summary)

            for order, sentence in enumerate(unit.sentences, 1):
                sentence_id = seed_id("sentence", *unit_key, sentence.text)
                _upsert(db, Sentence, sentence_id,
                        {"id": sentence_id, "unit_id": unit_id, "text": sentence.text, "sort_order": order}, summary)
                db.flush()
                _upsert(db, SentenceTranslation, (sentence_id, MEANING_LANGUAGE),
                        {"sentence_id": sentence_id, "language_code": MEANING_LANGUAGE, "translation": sentence.translation},
                        summary)
                for lang, (_, hi_sentences) in meanings.items():
                    if sentence.text in hi_sentences:
                        _upsert(db, SentenceTranslation, (sentence_id, lang),
                                {"sentence_id": sentence_id, "language_code": lang, "translation": hi_sentences[sentence.text]},
                                summary)

            for order, spec in enumerate(unit.questions, 1):
                question_id = seed_id("question", *unit_key, str(order))
                _upsert(
                    db, Question, question_id,
                    {
                        "id": question_id, "unit_id": unit_id, "type": spec.type, "prompt": spec.prompt, "hint": spec.hint,
                        "explanation": spec.explanation, "difficulty": spec.difficulty, "is_challenge": spec.is_challenge,
                        "sort_order": order, "text_language_code": spec.text_language_code,
                    },
                    summary,
                    insert_only={
                        "is_published": spec.is_published,
                        "prompt_image_ref": spec.prompt_image_ref,
                        "prompt_audio_ref": spec.prompt_audio_ref,
                    },
                )
                db.flush()

                # Option IDs come from the option text (not its position) so an ID never hints at the answer order.
                keep = []
                for option in spec.options:
                    option_id = seed_id("option", *unit_key, str(order), option.side or "-", option.text)
                    keep.append(option_id)
                    _upsert(
                        db, QuestionOption, option_id,
                        {
                            "id": option_id, "question_id": question_id, "text": option.text, "side": option.side,
                            "is_correct": option.is_correct, "correct_position": option.correct_position,
                            "match_key": option.match_key,
                        },
                        summary,
                        insert_only={"image_ref": option.image_ref, "audio_ref": option.audio_ref},
                    )
                db.execute(delete(QuestionOption).where(QuestionOption.question_id == question_id, QuestionOption.id.not_in(keep)))
                db.flush()

                # Links are add-only (the seed never deletes one, so admin-added links survive a re-run).
                for word in spec.words:
                    word_id = seed_id("vocabulary", *unit_key, word)
                    _upsert(db, QuestionVocabulary, (question_id, word_id), {"question_id": question_id, "vocabulary_id": word_id}, summary)
                db.flush()


def main() -> None:
    from app.db.session import dispose_engine, get_sessionmaker

    with get_sessionmaker()() as db:
        try:
            summary = seed_content(db)
            db.commit()
        except Exception:
            db.rollback()
            raise
    dispose_engine()
    for key in sorted(summary):
        print(f"{key}: {summary[key]}")


if __name__ == "__main__":
    main()
