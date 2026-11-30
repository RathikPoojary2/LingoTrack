"""Admin question management (mvp section 20): create, edit and publish exercises of every type.

Every write is validated with the SAME structural rules the content seed uses (`question_rules`), so a malformed
question (no correct answer, a matching pair without a partner, a published listening question without audio...) can
never be stored through either path. Publishing re-validates. Options keep their ids when the client sends them back,
so answers already stored by learners stay interpretable. There is no delete: unpublish instead.
"""
import uuid

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.models.course import Unit
from app.models.language import Language
from app.models.progress import QuestionAnswer
from app.models.question import Question, QuestionOption, QuestionVocabulary
from app.models.vocabulary import Vocabulary
from app.schemas.admin import AdminOption, AdminQuestion, AdminQuestionPage, OptionIn, QuestionCreate, QuestionReplace
from app.services import admin_content, progress as progress_service
from app.services.question_rules import OptionSpec, QuestionSpec, validate_question


def _spec(fields, options: list[OptionIn] | list[QuestionOption], published: bool) -> QuestionSpec:
    return QuestionSpec(
        type=fields.type, prompt=fields.prompt, hint=fields.hint, explanation=fields.explanation, difficulty=fields.difficulty,
        is_challenge=fields.is_challenge, is_published=published, prompt_image_ref=fields.prompt_image_ref,
        prompt_audio_ref=fields.prompt_audio_ref, text_language_code=fields.text_language_code,
        options=tuple(OptionSpec(o.text, o.is_correct, o.correct_position, o.side, o.match_key, o.image_ref, o.audio_ref) for o in options),
    )


def _validate(spec: QuestionSpec) -> None:
    errors = validate_question(spec)
    if errors:
        raise HTTPException(422, {"message": "The question is not valid", "errors": errors})


def _out(db: Session, q: Question, answers: int | None = None) -> AdminQuestion:
    unit = db.get(Unit, q.unit_id)
    links = list(db.scalars(select(QuestionVocabulary.vocabulary_id).where(QuestionVocabulary.question_id == q.id)))
    if answers is None:
        answers = db.scalar(select(func.count()).select_from(QuestionAnswer).where(QuestionAnswer.question_id == q.id)) or 0
    return AdminQuestion(
        id=q.id, unit_id=q.unit_id, unit_slug=unit.slug, type=q.type, prompt=q.prompt, hint=q.hint, explanation=q.explanation,
        difficulty=q.difficulty, is_challenge=q.is_challenge, is_published=q.is_published, prompt_image_ref=q.prompt_image_ref,
        prompt_audio_ref=q.prompt_audio_ref, text_language_code=q.text_language_code, sort_order=q.sort_order,
        options=[AdminOption(id=o.id, text=o.text, is_correct=o.is_correct, correct_position=o.correct_position, side=o.side,
                             match_key=o.match_key, image_ref=o.image_ref, audio_ref=o.audio_ref) for o in q.options],
        vocabulary_ids=sorted(links, key=str), answers_count=answers,
    )


def _load(db: Session, question_id: uuid.UUID) -> Question:
    q = db.scalar(select(Question).where(Question.id == question_id).options(selectinload(Question.options)))
    if q is None:
        raise HTTPException(404, "Question not found")
    return q


def _check_language(db: Session, code: str) -> None:
    if db.get(Language, code) is None:
        raise HTTPException(422, f"Unknown language code '{code}'")


def _set_links(db: Session, question: Question, vocabulary_ids: list[uuid.UUID]) -> None:
    if vocabulary_ids:
        found = set(db.scalars(select(Vocabulary.id).where(Vocabulary.id.in_(vocabulary_ids), Vocabulary.unit_id == question.unit_id)))
        missing = [str(v) for v in vocabulary_ids if v not in found]
        if missing:
            raise HTTPException(422, f"vocabulary_ids must be words of the question's unit (not found there: {', '.join(missing)})")
    for link in db.scalars(select(QuestionVocabulary).where(QuestionVocabulary.question_id == question.id)):
        if link.vocabulary_id not in vocabulary_ids:
            db.delete(link)
    existing = set(db.scalars(select(QuestionVocabulary.vocabulary_id).where(QuestionVocabulary.question_id == question.id)))
    for vocabulary_id in vocabulary_ids:
        if vocabulary_id not in existing:
            db.add(QuestionVocabulary(question_id=question.id, vocabulary_id=vocabulary_id))


def create_question(db: Session, body: QuestionCreate) -> AdminQuestion:
    if db.get(Unit, body.unit_id) is None:
        raise HTTPException(404, "Unit not found")
    _check_language(db, body.text_language_code)
    if any(o.id for o in body.options):
        raise HTTPException(422, "Options cannot carry an id when the question is created")
    _validate(_spec(body, body.options, body.is_published))
    question = Question(
        unit_id=body.unit_id, type=body.type, prompt=body.prompt, hint=body.hint, explanation=body.explanation,
        difficulty=body.difficulty, is_challenge=body.is_challenge, is_published=body.is_published,
        prompt_image_ref=body.prompt_image_ref, prompt_audio_ref=body.prompt_audio_ref, text_language_code=body.text_language_code,
        sort_order=(db.scalar(select(func.max(Question.sort_order)).where(Question.unit_id == body.unit_id)) or 0) + 1,
    )
    question.options = [QuestionOption(text=o.text, is_correct=o.is_correct, correct_position=o.correct_position, side=o.side,
                                       match_key=o.match_key, image_ref=o.image_ref, audio_ref=o.audio_ref) for o in body.options]
    db.add(question)
    db.flush()
    _set_links(db, question, body.vocabulary_ids)
    admin_content.commit(db)
    return _out(db, _load(db, question.id), answers=0)


def replace_question(db: Session, question_id: uuid.UUID, body: QuestionReplace) -> AdminQuestion:
    question = _load(db, question_id)
    _check_language(db, body.text_language_code)
    _validate(_spec(body, body.options, body.is_published))
    current = {o.id: o for o in question.options}
    keep: dict[uuid.UUID, OptionIn] = {}
    for option in body.options:
        if option.id is not None:
            if option.id not in current:
                raise HTTPException(422, f"Option {option.id} does not belong to this question")
            if option.id in keep:
                raise HTTPException(422, "Duplicate option id")
            keep[option.id] = option

    for field in ("type", "prompt", "hint", "explanation", "difficulty", "is_challenge", "is_published", "prompt_image_ref",
                  "prompt_audio_ref", "text_language_code"):
        setattr(question, field, getattr(body, field))
    for option_id, option in list(current.items()):
        if option_id not in keep:
            question.options.remove(option)  # delete-orphan
    for option in body.options:
        values = dict(text=option.text, is_correct=option.is_correct, correct_position=option.correct_position, side=option.side,
                      match_key=option.match_key, image_ref=option.image_ref, audio_ref=option.audio_ref)
        if option.id is not None:
            for name, value in values.items():
                setattr(current[option.id], name, value)
        else:
            question.options.append(QuestionOption(**values))
    db.flush()
    _set_links(db, question, body.vocabulary_ids)
    admin_content.commit(db)
    return _out(db, _load(db, question_id))


def set_published(db: Session, question_id: uuid.UUID, published: bool) -> AdminQuestion:
    question = _load(db, question_id)
    if published and not question.is_published:
        _validate(_spec(question, question.options, True))  # media and answer data must be complete before publishing
    question.is_published = published
    db.commit()
    return _out(db, _load(db, question_id))


def get_question(db: Session, question_id: uuid.UUID) -> AdminQuestion:
    return _out(db, _load(db, question_id))


def list_questions(
    db: Session, unit_id: uuid.UUID | None, qtype: str | None, is_published: bool | None, is_challenge: bool | None,
    q: str | None, limit: int, offset: int,
) -> AdminQuestionPage:
    query = select(Question)
    if unit_id:
        query = query.where(Question.unit_id == unit_id)
    if qtype:
        query = query.where(Question.type == qtype)
    if is_published is not None:
        query = query.where(Question.is_published == is_published)
    if is_challenge is not None:
        query = query.where(Question.is_challenge == is_challenge)
    if q and q.strip():
        query = query.where(func.lower(Question.prompt).like(progress_service._like_pattern(q), escape="\\"))
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = list(db.scalars(query.options(selectinload(Question.options)).order_by(Question.unit_id, Question.sort_order).limit(limit).offset(offset)))
    counts = {qid: n for qid, n in db.execute(
        select(QuestionAnswer.question_id, func.count()).where(QuestionAnswer.question_id.in_([r.id for r in rows])).group_by(QuestionAnswer.question_id)
    )} if rows else {}
    return AdminQuestionPage(items=[_out(db, r, counts.get(r.id, 0)) for r in rows], total=total, limit=limit, offset=offset)
