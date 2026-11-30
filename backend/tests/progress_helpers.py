"""Helpers for Feature 05 tests. They read the trusted stored answer data to build requests.

MOCKED tests only: in-memory SQLite and a fake Google verifier. Nothing here touches Neon or Google.
"""
import uuid

from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.models.course import Unit
from app.models.question import Question

SINGLE = ("multiple_choice", "image_selection", "listening")
TILES = ("drag_drop", "sentence_ordering", "fill_blank")


def new_id() -> str:
    return str(uuid.uuid4())


def questions_of(factory, unit_slug, *, challenge=None, published=True):
    """Questions (with options) of a seeded unit, in sort order."""
    with factory() as db:
        query = (
            select(Question)
            .join(Unit, Unit.id == Question.unit_id)
            .where(Unit.slug == unit_slug)
            .options(selectinload(Question.options))
            .order_by(Question.sort_order)
        )
        if challenge is not None:
            query = query.where(Question.is_challenge == challenge)
        if published is not None:
            query = query.where(Question.is_published == published)
        questions = list(db.scalars(query))
        db.expunge_all()
        return questions


def unit_id_of(factory, unit_slug) -> str:
    with factory() as db:
        return str(db.scalar(select(Unit.id).where(Unit.slug == unit_slug)))


def correct_answer(question) -> dict:
    options = question.options
    if question.type in SINGLE:
        return {"option_id": str(next(o.id for o in options if o.is_correct))}
    if question.type in TILES:
        ordered = sorted((o for o in options if o.correct_position is not None), key=lambda o: o.correct_position)
        return {"option_ids": [str(o.id) for o in ordered]}
    left = {o.match_key: o for o in options if o.side == "left"}
    right = {o.match_key: o for o in options if o.side == "right"}
    return {"pairs": [{"left_id": str(left[k].id), "right_id": str(right[k].id)} for k in left]}


def wrong_answer(question) -> dict:
    """A well-formed answer that is wrong (so the API must say 'incorrect', not 422)."""
    options = question.options
    if question.type in SINGLE:
        return {"option_id": str(next(o.id for o in options if not o.is_correct))}
    if question.type in TILES:
        ordered = [str(o.id) for o in sorted((o for o in options if o.correct_position is not None), key=lambda o: o.correct_position)]
        distractors = [str(o.id) for o in options if o.correct_position is None]
        if distractors:
            return {"option_ids": ordered[:-1] + [distractors[0]]}
        return {"option_ids": list(reversed(ordered))}
    answer = correct_answer(question)["pairs"]
    if len(answer) >= 2:
        answer = [{"left_id": answer[0]["left_id"], "right_id": answer[1]["right_id"]},
                  {"left_id": answer[1]["left_id"], "right_id": answer[0]["right_id"]}, *answer[2:]]
    return {"pairs": answer}


def challenge_body(questions, *, correct_count=None, attempt_id=None):
    """A full challenge submission: the first `correct_count` answers are right, the rest wrong (default: all right)."""
    correct_count = len(questions) if correct_count is None else correct_count
    return {
        "attempt_id": attempt_id or new_id(),
        "answers": [
            {"question_id": str(q.id), "answer": correct_answer(q) if i < correct_count else wrong_answer(q)}
            for i, q in enumerate(questions)
        ],
    }
