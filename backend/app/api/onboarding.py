from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.learning_settings import UserLearningSettings
from app.models.user import User
from app.schemas.onboarding import (
    LanguagesUpdateRequest,
    LearningSettingsOut,
    OnboardingRequest,
    OnboardingStatus,
)
from app.services import onboarding as service

# Every route acts on the authenticated user only: there is no user id in any path or body,
# so a user cannot read or change someone else's profile.
router = APIRouter(prefix="/onboarding", tags=["onboarding"])


@router.get("", response_model=OnboardingStatus, summary="Onboarding status and saved preferences")
def get_onboarding(user: User = Depends(get_current_user)) -> OnboardingStatus:
    return OnboardingStatus(
        onboarding_completed=user.onboarding_completed,
        settings=LearningSettingsOut.model_validate(user.learning_settings) if user.learning_settings else None,
    )


@router.post(
    "",
    response_model=LearningSettingsOut,
    status_code=status.HTTP_201_CREATED,
    summary="Complete onboarding",
)
def complete_onboarding(
    body: OnboardingRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserLearningSettings:
    return service.complete_onboarding(db, user, body.interface_language, body.learning_language, body.level)


@router.put("/languages", response_model=LearningSettingsOut, summary="Change interface/learning language")
def update_languages(
    body: LanguagesUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserLearningSettings:
    return service.update_languages(db, user, body.interface_language, body.learning_language, body.level)
