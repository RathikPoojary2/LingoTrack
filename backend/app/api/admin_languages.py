from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.db.session import get_db
from app.schemas.admin import AdminLanguage, LanguageCreate, LanguageUpdate
from app.services import admin_languages

router = APIRouter(prefix="/admin/languages", tags=["admin"], dependencies=[Depends(require_admin)])


@router.get("", response_model=list[AdminLanguage], summary="All languages, including inactive ones, with usage counts")
def list_languages(db: Session = Depends(get_db)):
    return admin_languages.list_languages(db)


@router.post("", response_model=AdminLanguage, status_code=status.HTTP_201_CREATED, summary="Add a language")
def create_language(body: LanguageCreate, db: Session = Depends(get_db)):
    return admin_languages.create_language(db, body)


@router.patch("/{code}", response_model=AdminLanguage, summary="Edit a language or change where it can be used")
def update_language(code: str, body: LanguageUpdate, db: Session = Depends(get_db)):
    return admin_languages.update_language(db, code, body)
