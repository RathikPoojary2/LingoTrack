"""Admin language management (mvp section 20): which languages exist and which can be interface/learning languages.

Guard rails: English is the fallback language and stays active and an interface language; a language that learners
currently use, or that has published courses, cannot be switched off from under them.
"""
from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.course import Course
from app.models.language import Language
from app.models.learning_settings import UserLearningSettings
from app.schemas.admin import AdminLanguage, LanguageCreate, LanguageUpdate
from app.services.meanings import FALLBACK_LANGUAGE


def _usage(db: Session, code: str) -> tuple[int, int]:
    interface = db.scalar(select(func.count()).select_from(UserLearningSettings).where(UserLearningSettings.interface_language_code == code)) or 0
    learning = db.scalar(select(func.count()).select_from(UserLearningSettings).where(UserLearningSettings.learning_language_code == code)) or 0
    return interface, learning


def _out(db: Session, language: Language) -> AdminLanguage:
    interface, learning = _usage(db, language.code)
    return AdminLanguage(
        code=language.code, name=language.name, native_name=language.native_name, flag=language.flag,
        interface_sentence=language.interface_sentence, is_interface_language=language.is_interface_language,
        is_learning_language=language.is_learning_language, is_active=language.is_active, sort_order=language.sort_order,
        locale=language.locale, text_direction=language.text_direction,
        interface_users=interface, learning_users=learning,
    )


def list_languages(db: Session) -> list[AdminLanguage]:
    return [_out(db, l) for l in db.scalars(select(Language).order_by(Language.sort_order, Language.name))]


def create_language(db: Session, body: LanguageCreate) -> AdminLanguage:
    if db.get(Language, body.code) is not None:
        raise HTTPException(409, f"Language '{body.code}' already exists")
    if body.is_interface_language and not body.interface_sentence:
        raise HTTPException(422, "An interface language needs an interface_sentence (for example 'I speak English')")
    language = Language(**body.model_dump())
    db.add(language)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, f"Language '{body.code}' already exists")
    return _out(db, language)


def update_language(db: Session, code: str, body: LanguageUpdate) -> AdminLanguage:
    language = db.get(Language, code)
    if language is None:
        raise HTTPException(404, "Language not found")
    changes = body.model_dump(exclude_unset=True)
    new = {name: changes.get(name, getattr(language, name)) for name in
           ("is_active", "is_interface_language", "is_learning_language", "interface_sentence")}
    if new["is_interface_language"] and not new["interface_sentence"]:
        raise HTTPException(422, "An interface language needs an interface_sentence")
    if code == FALLBACK_LANGUAGE and not (new["is_active"] and new["is_interface_language"]):
        raise HTTPException(409, "English is the fallback language and must stay active and available as an interface language")

    turning_on_learning = new["is_learning_language"] and not language.is_learning_language
    if turning_on_learning and not db.scalar(select(func.count()).select_from(Course).where(Course.language_code == code, Course.is_published)):
        raise HTTPException(409, "Seed and publish a beginner course for this language before making it a learning language")

    interface_users, learning_users = _usage(db, code)
    turning_off_interface = language.is_interface_language and not (new["is_active"] and new["is_interface_language"])
    turning_off_learning = language.is_learning_language and not (new["is_active"] and new["is_learning_language"])
    if turning_off_interface and interface_users:
        raise HTTPException(409, f"{interface_users} learner(s) use this as their interface language")
    if turning_off_learning:
        if learning_users:
            raise HTTPException(409, f"{learning_users} learner(s) are learning this language")
        if db.scalar(select(func.count()).select_from(Course).where(Course.language_code == code, Course.is_published)):
            raise HTTPException(409, "This language has published courses; unpublish them first")

    for name, value in changes.items():
        setattr(language, name, value)
    db.commit()
    return _out(db, language)
