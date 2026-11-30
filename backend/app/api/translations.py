from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.translations import TranslationRequest, TranslationsOut
from app.services import translations
from app.services.translation_provider import TranslationProvider, get_translation_provider

# Signed-in users only; onboarding is NOT required because the interface language is chosen during onboarding.
# A POST because a call may fill the cache. Clients send catalog keys, never text.
router = APIRouter(tags=["translations"])


@router.post("/translations", response_model=TranslationsOut, summary="Interface texts in an interface language (cached, English fallback)")
def post_translations(
    body: TranslationRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    provider: TranslationProvider | None = Depends(get_translation_provider),
):
    return translations.get_translations(db, user, body.language, body.keys, provider)
