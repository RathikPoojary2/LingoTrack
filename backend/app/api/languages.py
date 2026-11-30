from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.language import Language
from app.schemas.language import LanguageOut
from app.services import language_catalogue

router = APIRouter(prefix="/languages", tags=["languages"])


@router.get("", response_model=list[LanguageOut], summary="Supported languages")
def list_languages(db: Session = Depends(get_db)) -> list[LanguageOut]:
    """Active languages with flags for whether each can be an interface and/or learning language."""
    rows = db.scalars(select(Language).where(Language.is_active).order_by(Language.sort_order, Language.name))
    return [
        LanguageOut.model_validate(row).model_copy(update={
            "learning_status": language_catalogue.learning_status(row), "speaking_status": language_catalogue.speaking_status(row.code),
        })
        for row in rows
    ]
