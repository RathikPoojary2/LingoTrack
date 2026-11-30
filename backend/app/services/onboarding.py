from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.language import Language
from app.models.learning_settings import DEFAULT_LEVEL, UserLearningSettings
from app.models.user import User


def validate_language_choice(db: Session, interface_code: str, learning_code: str) -> None:
    """Server-side language rules. The UI disables the same option, but this is the real check."""
    if interface_code == learning_code:
        raise HTTPException(
            422,
            "The learning language must be different from the interface language",
        )

    languages = {
        lang.code: lang
        for lang in db.scalars(select(Language).where(Language.code.in_([interface_code, learning_code])))
    }
    interface = languages.get(interface_code)
    learning = languages.get(learning_code)

    if interface is None or not interface.is_active or not interface.is_interface_language:
        raise HTTPException(
            422,
            f"'{interface_code}' is not available as an interface language",
        )
    if learning is None or not learning.is_active or not learning.is_learning_language:
        raise HTTPException(
            422,
            f"'{learning_code}' is not available as a learning language",
        )


def complete_onboarding(db: Session, user: User, interface_code: str, learning_code: str, level: str) -> UserLearningSettings:
    if user.learning_settings is not None:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Onboarding is already completed; use PUT /onboarding/languages to change your languages",
        )
    validate_language_choice(db, interface_code, learning_code)

    settings = UserLearningSettings(
        user_id=user.id,
        interface_language_code=interface_code,
        learning_language_code=learning_code,
        level=level or DEFAULT_LEVEL,
    )
    db.add(settings)
    try:
        db.commit()
    except IntegrityError:
        # Two simultaneous submissions: the primary key on user_id lets only one win.
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Onboarding is already completed")
    db.refresh(user)
    return user.learning_settings


def update_languages(
    db: Session, user: User, interface_code: str, learning_code: str, level: str | None
) -> UserLearningSettings:
    settings = user.learning_settings
    if settings is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Complete onboarding first with POST /onboarding")
    validate_language_choice(db, interface_code, learning_code)

    settings.interface_language_code = interface_code
    settings.learning_language_code = learning_code
    if level is not None:
        settings.level = level
    db.commit()
    db.refresh(user)
    db.refresh(user.learning_settings)
    return user.learning_settings
