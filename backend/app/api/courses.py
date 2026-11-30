import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_onboarded_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.content import CourseDetail, CourseOut, SectionOut
from app.services import content

# Read-only and scoped to the signed-in user's learning language.
router = APIRouter(tags=["courses"])


@router.get("/courses", response_model=list[CourseOut], summary="Published courses in your learning language")
def list_courses(user: User = Depends(get_onboarded_user), db: Session = Depends(get_db)):
    return content.list_courses(db, user)


@router.get("/courses/{course_id}", response_model=CourseDetail, summary="Course with sections and units")
def get_course(course_id: uuid.UUID, user: User = Depends(get_onboarded_user), db: Session = Depends(get_db)):
    return content.get_course(db, user, course_id)


@router.get("/sections", response_model=list[SectionOut], summary="Sections with their units")
def list_sections(
    course_id: uuid.UUID | None = None,
    user: User = Depends(get_onboarded_user),
    db: Session = Depends(get_db),
):
    return content.list_sections(db, user, course_id)


@router.get("/sections/{section_id}", response_model=SectionOut, summary="One section with its units")
def get_section(section_id: uuid.UUID, user: User = Depends(get_onboarded_user), db: Session = Depends(get_db)):
    return content.get_section(db, user, section_id)
