"""Admin course management (mvp section 20): courses, sections, units, vocabulary and sentences.

There are deliberately no delete operations: learner history (progress, answers, vocabulary) is protected with
RESTRICT foreign keys, so content is retired by unpublishing it. Unique slugs / words / positions return 409.
"""
import uuid

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.course import Course, Section, Unit
from app.models.language import Language
from app.models.question import Question
from app.models.vocabulary import Sentence, SentenceTranslation, Vocabulary, VocabularyTranslation
from app.schemas.admin import (
    AdminCourse, AdminCourseTree, AdminSection, AdminSentence, AdminUnit, AdminVocabulary, CourseCreate, CourseUpdate,
    SectionCreate, SectionUpdate, SentenceCreate, SentenceUpdate, UnitCreate, UnitUpdate, VocabularyCreate, VocabularyUpdate,
)

CONFLICT = "That conflicts with an existing record (duplicate slug, word or position)"


def commit(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, CONFLICT)


def _get(db: Session, model, key, label: str):
    row = db.get(model, key)
    if row is None:
        raise HTTPException(404, f"{label} not found")
    return row


def _apply(row, changes: dict, non_nullable: tuple[str, ...]) -> None:
    for name, value in changes.items():
        if value is None and name in non_nullable:
            raise HTTPException(422, f"{name} cannot be empty")
        setattr(row, name, value)


def _require_learning_language(db: Session, code: str) -> None:
    language = db.get(Language, code)
    if language is None or not language.is_active or not language.is_learning_language:
        raise HTTPException(422, f"'{code}' is not an active learning language")


def _require_languages(db: Session, codes) -> None:
    known = set(db.scalars(select(Language.code).where(Language.code.in_(list(codes)))))
    missing = sorted(set(codes) - known)
    if missing:
        raise HTTPException(422, f"Unknown language code(s): {', '.join(missing)}")


def _next(db: Session, column, *where) -> int:
    return (db.scalar(select(func.max(column)).where(*where)) or 0) + 1


# --- courses --------------------------------------------------------------------------------------------------------

def _course_out(db: Session, course: Course) -> dict:
    sections = db.scalar(select(func.count()).select_from(Section).where(Section.course_id == course.id)) or 0
    units = db.scalar(select(func.count()).select_from(Unit).join(Section, Section.id == Unit.section_id).where(Section.course_id == course.id)) or 0
    return dict(id=course.id, slug=course.slug, language_code=course.language_code, level=course.level, title=course.title,
                description=course.description, is_published=course.is_published, sections_count=sections, units_count=units,
                created_at=course.created_at, updated_at=course.updated_at)


def list_courses(db: Session) -> list[AdminCourse]:
    return [AdminCourse(**_course_out(db, c)) for c in db.scalars(select(Course).order_by(Course.language_code, Course.level, Course.slug))]


def _unit_out(db: Session, unit: Unit) -> AdminUnit:
    count = lambda model, *extra: db.scalar(select(func.count()).select_from(model).where(model.unit_id == unit.id, *extra)) or 0
    return AdminUnit(
        id=unit.id, section_id=unit.section_id, slug=unit.slug, title=unit.title, goal=unit.goal, intro=unit.intro,
        illustration_ref=unit.illustration_ref, sort_order=unit.sort_order, pass_threshold_percent=unit.pass_threshold_percent,
        is_published=unit.is_published, vocabulary_count=count(Vocabulary), sentences_count=count(Sentence),
        questions_total=count(Question), questions_published=count(Question, Question.is_published),
    )


def get_course_tree(db: Session, course_id: uuid.UUID) -> AdminCourseTree:
    course = _get(db, Course, course_id, "Course")
    sections = [
        AdminSection(id=s.id, course_id=s.course_id, slug=s.slug, title=s.title, goal=s.goal, sort_order=s.sort_order,
                     is_published=s.is_published, units=[_unit_out(db, u) for u in s.units])
        for s in db.scalars(select(Section).where(Section.course_id == course.id).order_by(Section.sort_order))
    ]
    return AdminCourseTree(**_course_out(db, course), sections=sections)


def create_course(db: Session, body: CourseCreate) -> AdminCourse:
    _require_learning_language(db, body.language_code)
    course = Course(**body.model_dump())
    db.add(course)
    commit(db)
    return AdminCourse(**_course_out(db, course))


def update_course(db: Session, course_id: uuid.UUID, body: CourseUpdate) -> AdminCourse:
    course = _get(db, Course, course_id, "Course")
    changes = body.model_dump(exclude_unset=True)
    if "language_code" in changes:
        _require_learning_language(db, changes["language_code"])
    _apply(course, changes, ("language_code", "level", "title", "is_published"))
    commit(db)
    db.refresh(course)
    return AdminCourse(**_course_out(db, course))


# --- sections and units -------------------------------------------------------------------------------------------------

def _section_out(db: Session, section: Section) -> AdminSection:
    return AdminSection(id=section.id, course_id=section.course_id, slug=section.slug, title=section.title, goal=section.goal,
                        sort_order=section.sort_order, is_published=section.is_published, units=[_unit_out(db, u) for u in section.units])


def create_section(db: Session, course_id: uuid.UUID, body: SectionCreate) -> AdminSection:
    _get(db, Course, course_id, "Course")
    values = body.model_dump()
    values["sort_order"] = values["sort_order"] or _next(db, Section.sort_order, Section.course_id == course_id)
    section = Section(course_id=course_id, **values)
    db.add(section)
    commit(db)
    db.refresh(section)
    return _section_out(db, section)


def update_section(db: Session, section_id: uuid.UUID, body: SectionUpdate) -> AdminSection:
    section = _get(db, Section, section_id, "Section")
    _apply(section, body.model_dump(exclude_unset=True), ("title", "sort_order", "is_published"))
    commit(db)
    db.refresh(section)
    return _section_out(db, section)


def create_unit(db: Session, section_id: uuid.UUID, body: UnitCreate) -> AdminUnit:
    _get(db, Section, section_id, "Section")
    values = body.model_dump()
    values["sort_order"] = values["sort_order"] or _next(db, Unit.sort_order, Unit.section_id == section_id)
    unit = Unit(section_id=section_id, **values)
    db.add(unit)
    commit(db)
    return _unit_out(db, unit)


def update_unit(db: Session, unit_id: uuid.UUID, body: UnitUpdate) -> AdminUnit:
    unit = _get(db, Unit, unit_id, "Unit")
    _apply(unit, body.model_dump(exclude_unset=True), ("title", "sort_order", "pass_threshold_percent", "is_published"))
    commit(db)
    return _unit_out(db, unit)


# --- vocabulary ---------------------------------------------------------------------------------------------------------

def _vocab_out(word: Vocabulary) -> AdminVocabulary:
    return AdminVocabulary(id=word.id, unit_id=word.unit_id, word=word.word, pronunciation=word.pronunciation, image_ref=word.image_ref,
                           audio_ref=word.audio_ref, sort_order=word.sort_order, meanings={t.language_code: t.meaning for t in word.translations})


def list_vocabulary(db: Session, unit_id: uuid.UUID) -> list[AdminVocabulary]:
    _get(db, Unit, unit_id, "Unit")
    return [_vocab_out(w) for w in db.scalars(select(Vocabulary).where(Vocabulary.unit_id == unit_id).order_by(Vocabulary.sort_order))]


def create_vocabulary(db: Session, unit_id: uuid.UUID, body: VocabularyCreate) -> AdminVocabulary:
    _get(db, Unit, unit_id, "Unit")
    _require_languages(db, body.meanings)
    word = Vocabulary(unit_id=unit_id, word=body.word, pronunciation=body.pronunciation, image_ref=body.image_ref, audio_ref=body.audio_ref,
                      sort_order=body.sort_order or _next(db, Vocabulary.sort_order, Vocabulary.unit_id == unit_id))
    word.translations = [VocabularyTranslation(language_code=code, meaning=meaning) for code, meaning in body.meanings.items()]
    db.add(word)
    commit(db)
    return _vocab_out(word)


def update_vocabulary(db: Session, vocabulary_id: uuid.UUID, body: VocabularyUpdate) -> AdminVocabulary:
    word = _get(db, Vocabulary, vocabulary_id, "Vocabulary item")
    changes = body.model_dump(exclude_unset=True)
    meanings = changes.pop("meanings", None)
    _apply(word, changes, ("word", "sort_order"))
    if meanings:
        _require_languages(db, meanings)
        existing = {t.language_code: t for t in word.translations}
        for code, meaning in meanings.items():
            if code in existing:
                existing[code].meaning = meaning
            else:
                word.translations.append(VocabularyTranslation(language_code=code, meaning=meaning))
    commit(db)
    db.refresh(word)
    return _vocab_out(word)


# --- sentences ----------------------------------------------------------------------------------------------------------

def _sentence_out(sentence: Sentence) -> AdminSentence:
    return AdminSentence(id=sentence.id, unit_id=sentence.unit_id, text=sentence.text, audio_ref=sentence.audio_ref,
                         sort_order=sentence.sort_order, translations={t.language_code: t.translation for t in sentence.translations})


def list_sentences(db: Session, unit_id: uuid.UUID) -> list[AdminSentence]:
    _get(db, Unit, unit_id, "Unit")
    return [_sentence_out(s) for s in db.scalars(select(Sentence).where(Sentence.unit_id == unit_id).order_by(Sentence.sort_order))]


def create_sentence(db: Session, unit_id: uuid.UUID, body: SentenceCreate) -> AdminSentence:
    _get(db, Unit, unit_id, "Unit")
    _require_languages(db, body.translations)
    sentence = Sentence(unit_id=unit_id, text=body.text, audio_ref=body.audio_ref,
                        sort_order=body.sort_order or _next(db, Sentence.sort_order, Sentence.unit_id == unit_id))
    sentence.translations = [SentenceTranslation(language_code=code, translation=text) for code, text in body.translations.items()]
    db.add(sentence)
    commit(db)
    return _sentence_out(sentence)


def update_sentence(db: Session, sentence_id: uuid.UUID, body: SentenceUpdate) -> AdminSentence:
    sentence = _get(db, Sentence, sentence_id, "Sentence")
    changes = body.model_dump(exclude_unset=True)
    translations = changes.pop("translations", None)
    _apply(sentence, changes, ("text", "sort_order"))
    if translations:
        _require_languages(db, translations)
        existing = {t.language_code: t for t in sentence.translations}
        for code, text in translations.items():
            if code in existing:
                existing[code].translation = text
            else:
                sentence.translations.append(SentenceTranslation(language_code=code, translation=text))
    commit(db)
    db.refresh(sentence)
    return _sentence_out(sentence)
