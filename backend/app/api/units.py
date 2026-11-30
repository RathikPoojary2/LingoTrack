import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_onboarded_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.content import QuestionOut, UnitDetail
from app.services import content

router = APIRouter(prefix="/units", tags=["units"])


@router.get("/{unit_id}", response_model=UnitDetail, summary="Unit introduction, vocabulary and sentences")
def get_unit(unit_id: uuid.UUID, user: User = Depends(get_onboarded_user), db: Session = Depends(get_db)):
    return content.get_unit(db, user, unit_id)


@router.get(
    "/{unit_id}/questions",
    response_model=list[QuestionOut],
    summary="Published exercises for a unit (answers are never included)",
)
def get_unit_questions(
    unit_id: uuid.UUID,
    challenge: bool | None = None,
    user: User = Depends(get_onboarded_user),
    db: Session = Depends(get_db),
):
    """`challenge=true` returns only the unit challenge, `false` only practice exercises."""
    return content.get_unit_questions(db, user, unit_id, challenge)
