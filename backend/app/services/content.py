"""Read-side content delivery: visibility rules, meaning fallback, and answer-free question payloads."""
import secrets
import uuid

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.models.course import Course, Section, Unit
from app.models.question import Question
from app.models.user import User
from app.models.vocabulary import Sentence, Vocabulary
from app.schemas.content import (
    CourseDetail,
    CourseOut,
    OptionOut,
    QuestionOut,
    SectionOut,
    SentenceOut,
    UnitDetail,
    UnitSummary,
    VocabularyOut,
)
from app.services import progress
from app.services.meanings import pick_translation as _pick_translation

_random = secrets.SystemRandom()


def _not_found(what: str) -> HTTPException:
    # Identical for "does not exist", "unpublished" and "other language" so existence is not leaked.
    return HTTPException(404, f"{what} not found")


def _learning_code(user: User) -> str:
    return user.learning_settings.learning_language_code


def _interface_code(user: User) -> str:
    return user.learning_settings.interface_language_code


# --- courses / sections -------------------------------------------------------

def _unit_summary(unit: Unit, states: dict) -> UnitSummary:
    state = states.get(unit.id)
    return UnitSummary(
        id=unit.id, slug=unit.slug, title=unit.title, goal=unit.goal, illustration_ref=unit.illustration_ref,
        sort_order=unit.sort_order,
        # Computed on the server from the learner's saved progress; defaults to locked if the unit is not in the path.
        is_locked=True if state is None else state.is_locked,
        status=progress.LOCKED if state is None else state.status,
    )


def _section_out(section: Section, states: dict) -> SectionOut:
    return SectionOut(
        id=section.id,
        course_id=section.course_id,
        slug=section.slug,
        title=section.title,
        goal=section.goal,
        sort_order=section.sort_order,
        units=[_unit_summary(u, states) for u in section.units if u.is_published],
    )


def list_courses(db: Session, user: User) -> list[CourseOut]:
    courses = db.scalars(
        select(Course)
        .where(Course.is_published, Course.language_code == _learning_code(user))
        .order_by(Course.level, Course.title)
    )
    return [CourseOut.model_validate(c) for c in courses]


def _visible_course(db: Session, user: User, course_id: uuid.UUID) -> Course:
    course = db.scalar(
        select(Course)
        .where(Course.id == course_id, Course.is_published, Course.language_code == _learning_code(user))
        .options(selectinload(Course.sections).selectinload(Section.units))
    )
    if course is None:
        raise _not_found("Course")
    return course


def get_course(db: Session, user: User, course_id: uuid.UUID) -> CourseDetail:
    course = _visible_course(db, user, course_id)
    states = progress.unit_states(db, user)
    return CourseDetail(
        **CourseOut.model_validate(course).model_dump(),
        sections=[_section_out(s, states) for s in course.sections if s.is_published],
    )


def list_sections(db: Session, user: User, course_id: uuid.UUID | None) -> list[SectionOut]:
    query = (
        select(Section)
        .join(Course, Section.course_id == Course.id)
        .where(Section.is_published, Course.is_published, Course.language_code == _learning_code(user))
        .options(selectinload(Section.units))
        .order_by(Course.title, Section.sort_order)
    )
    if course_id is not None:
        query = query.where(Course.id == course_id)
    states = progress.unit_states(db, user)
    return [_section_out(s, states) for s in db.scalars(query)]


def get_section(db: Session, user: User, section_id: uuid.UUID) -> SectionOut:
    section = db.scalar(
        select(Section)
        .join(Course, Section.course_id == Course.id)
        .where(
            Section.id == section_id,
            Section.is_published,
            Course.is_published,
            Course.language_code == _learning_code(user),
        )
        .options(selectinload(Section.units))
    )
    if section is None:
        raise _not_found("Section")
    return _section_out(section, progress.unit_states(db, user))


# --- units -----------------------------------------------------------------------

def visible_unit(db: Session, user: User, unit_id: uuid.UUID) -> Unit:
    unit = db.scalar(
        select(Unit)
        .join(Section, Unit.section_id == Section.id)
        .join(Course, Section.course_id == Course.id)
        .where(
            Unit.id == unit_id,
            Unit.is_published,
            Section.is_published,
            Course.is_published,
            Course.language_code == _learning_code(user),
        )
    )
    if unit is None:
        raise _not_found("Unit")
    return unit


def _challenge_count(db: Session, unit_id: uuid.UUID) -> int:
    return db.scalar(
        select(func.count()).select_from(Question).where(
            Question.unit_id == unit_id, Question.is_published, Question.is_challenge
        )
    ) or 0


def get_unit(db: Session, user: User, unit_id: uuid.UUID) -> UnitDetail:
    unit = visible_unit(db, user, unit_id)
    state = progress.require_access(db, user, unit)  # 403 "Unit locked" until the previous unit is completed
    interface = _interface_code(user)

    vocabulary = []
    for word in db.scalars(
        select(Vocabulary).where(Vocabulary.unit_id == unit.id).options(selectinload(Vocabulary.translations)).order_by(Vocabulary.sort_order)
    ):
        meaning, language, fallback = _pick_translation(word.translations, interface, lambda r: r.meaning)
        vocabulary.append(
            VocabularyOut(
                id=word.id, word=word.word, pronunciation=word.pronunciation, image_ref=word.image_ref,
                audio_ref=word.audio_ref, meaning=meaning, meaning_language=language, is_fallback=fallback,
            )
        )

    sentences = []
    for sentence in db.scalars(
        select(Sentence).where(Sentence.unit_id == unit.id).options(selectinload(Sentence.translations)).order_by(Sentence.sort_order)
    ):
        translation, language, fallback = _pick_translation(sentence.translations, interface, lambda r: r.translation)
        sentences.append(
            SentenceOut(
                id=sentence.id, text=sentence.text, audio_ref=sentence.audio_ref, translation=translation,
                translation_language=language, is_fallback=fallback,
            )
        )

    return UnitDetail(
        **_unit_summary(unit, {unit.id: state}).model_dump(),
        section_id=unit.section_id,
        intro=unit.intro,
        pass_threshold_percent=unit.pass_threshold_percent,
        challenge_question_count=_challenge_count(db, unit.id),
        vocabulary=vocabulary,
        sentences=sentences,
    )


# --- questions -------------------------------------------------------------------

def _question_out(question: Question, interface_code: str) -> QuestionOut:
    # Only allow-listed fields are copied; is_correct / correct_position / match_key / explanation never leave here.
    options = list(question.options)
    if question.type == "matching":
        left = [o for o in options if o.side == "left"]
        right = [o for o in options if o.side == "right"]
        _random.shuffle(left)
        _random.shuffle(right)
        options = left + right
    else:
        _random.shuffle(options)

    return QuestionOut(
        id=question.id,
        type=question.type,
        prompt=question.prompt,
        hint=question.hint,
        prompt_image_ref=question.prompt_image_ref,
        prompt_audio_ref=question.prompt_audio_ref,
        difficulty=question.difficulty,
        is_challenge=question.is_challenge,
        text_language_code=question.text_language_code,
        is_fallback=question.text_language_code != interface_code,
        options=[
            OptionOut(id=o.id, text=o.text, image_ref=o.image_ref, audio_ref=o.audio_ref, side=o.side)
            for o in options
        ],
    )


def get_unit_questions(db: Session, user: User, unit_id: uuid.UUID, challenge: bool | None) -> list[QuestionOut]:
    unit = visible_unit(db, user, unit_id)
    progress.require_access(db, user, unit)  # 403 "Unit locked"
    query = (
        select(Question)
        .where(Question.unit_id == unit.id, Question.is_published)
        .options(selectinload(Question.options))
        .order_by(Question.sort_order)
    )
    if challenge is not None:
        query = query.where(Question.is_challenge == challenge)
    interface = _interface_code(user)
    return [_question_out(q, interface) for q in db.scalars(query)]
