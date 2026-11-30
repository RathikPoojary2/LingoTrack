import uuid

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.db.session import get_db
from app.schemas.admin import AdminQuestion, AdminQuestionPage, PublishUpdate, QuestionCreate, QuestionReplace
from app.schemas.content import QuestionType
from app.services import admin_questions

# Admin responses include answer data; this router must stay behind require_admin.
router = APIRouter(prefix="/admin/questions", tags=["admin"], dependencies=[Depends(require_admin)])


@router.get("", response_model=AdminQuestionPage, summary="Search questions with their answer data")
def list_questions(
    unit_id: uuid.UUID | None = None,
    type: QuestionType | None = None,
    is_published: bool | None = None,
    is_challenge: bool | None = None,
    q: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    return admin_questions.list_questions(db, unit_id, type, is_published, is_challenge, q, limit, offset)


@router.post("", response_model=AdminQuestion, status_code=status.HTTP_201_CREATED, summary="Create a question")
def create_question(body: QuestionCreate, db: Session = Depends(get_db)):
    return admin_questions.create_question(db, body)


@router.get("/{question_id}", response_model=AdminQuestion, summary="One question with its answer data")
def get_question(question_id: uuid.UUID, db: Session = Depends(get_db)):
    return admin_questions.get_question(db, question_id)


@router.put("/{question_id}", response_model=AdminQuestion, summary="Replace a question's content and options")
def replace_question(question_id: uuid.UUID, body: QuestionReplace, db: Session = Depends(get_db)):
    return admin_questions.replace_question(db, question_id, body)


@router.patch("/{question_id}/publish", response_model=AdminQuestion, summary="Publish or unpublish (publishing re-validates)")
def publish_question(question_id: uuid.UUID, body: PublishUpdate, db: Session = Depends(get_db)):
    return admin_questions.set_published(db, question_id, body.is_published)
