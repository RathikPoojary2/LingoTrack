import uuid

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.db.session import get_db
from app.schemas.admin import (
    AdminCourse, AdminCourseTree, AdminSection, AdminSentence, AdminUnit, AdminVocabulary, CourseCreate, CourseUpdate,
    SectionCreate, SectionUpdate, SentenceCreate, SentenceUpdate, UnitCreate, UnitUpdate, VocabularyCreate, VocabularyUpdate,
)
from app.services import admin_content

# Course management (mvp section 20). Admin only. No delete routes: retire content by unpublishing it.
router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_admin)])


@router.get("/courses", response_model=list[AdminCourse], summary="All courses, published or not")
def list_courses(db: Session = Depends(get_db)):
    return admin_content.list_courses(db)


@router.post("/courses", response_model=AdminCourse, status_code=status.HTTP_201_CREATED, summary="Create a course")
def create_course(body: CourseCreate, db: Session = Depends(get_db)):
    return admin_content.create_course(db, body)


@router.get("/courses/{course_id}", response_model=AdminCourseTree, summary="A course with its sections and units")
def get_course(course_id: uuid.UUID, db: Session = Depends(get_db)):
    return admin_content.get_course_tree(db, course_id)


@router.put("/courses/{course_id}", response_model=AdminCourse, summary="Edit a course (send only the fields to change)")
def update_course(course_id: uuid.UUID, body: CourseUpdate, db: Session = Depends(get_db)):
    return admin_content.update_course(db, course_id, body)


@router.post("/courses/{course_id}/sections", response_model=AdminSection, status_code=status.HTTP_201_CREATED, summary="Add a section")
def create_section(course_id: uuid.UUID, body: SectionCreate, db: Session = Depends(get_db)):
    return admin_content.create_section(db, course_id, body)


@router.put("/sections/{section_id}", response_model=AdminSection, summary="Edit a section")
def update_section(section_id: uuid.UUID, body: SectionUpdate, db: Session = Depends(get_db)):
    return admin_content.update_section(db, section_id, body)


@router.post("/sections/{section_id}/units", response_model=AdminUnit, status_code=status.HTTP_201_CREATED, summary="Add a unit")
def create_unit(section_id: uuid.UUID, body: UnitCreate, db: Session = Depends(get_db)):
    return admin_content.create_unit(db, section_id, body)


@router.put("/units/{unit_id}", response_model=AdminUnit, summary="Edit a unit, including its pass threshold")
def update_unit(unit_id: uuid.UUID, body: UnitUpdate, db: Session = Depends(get_db)):
    return admin_content.update_unit(db, unit_id, body)


@router.get("/units/{unit_id}/vocabulary", response_model=list[AdminVocabulary], summary="A unit's vocabulary with all meanings")
def list_vocabulary(unit_id: uuid.UUID, db: Session = Depends(get_db)):
    return admin_content.list_vocabulary(db, unit_id)


@router.post("/units/{unit_id}/vocabulary", response_model=AdminVocabulary, status_code=status.HTTP_201_CREATED, summary="Add a word")
def create_vocabulary(unit_id: uuid.UUID, body: VocabularyCreate, db: Session = Depends(get_db)):
    return admin_content.create_vocabulary(db, unit_id, body)


@router.put("/vocabulary/{vocabulary_id}", response_model=AdminVocabulary, summary="Edit a word or add/replace meanings")
def update_vocabulary(vocabulary_id: uuid.UUID, body: VocabularyUpdate, db: Session = Depends(get_db)):
    return admin_content.update_vocabulary(db, vocabulary_id, body)


@router.get("/units/{unit_id}/sentences", response_model=list[AdminSentence], summary="A unit's sentences with all translations")
def list_sentences(unit_id: uuid.UUID, db: Session = Depends(get_db)):
    return admin_content.list_sentences(db, unit_id)


@router.post("/units/{unit_id}/sentences", response_model=AdminSentence, status_code=status.HTTP_201_CREATED, summary="Add a sentence")
def create_sentence(unit_id: uuid.UUID, body: SentenceCreate, db: Session = Depends(get_db)):
    return admin_content.create_sentence(db, unit_id, body)


@router.put("/sentences/{sentence_id}", response_model=AdminSentence, summary="Edit a sentence or add/replace translations")
def update_sentence(sentence_id: uuid.UUID, body: SentenceUpdate, db: Session = Depends(get_db)):
    return admin_content.update_sentence(db, sentence_id, body)
