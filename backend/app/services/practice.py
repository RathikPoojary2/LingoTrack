"""Practice (mvp §15): extra exercises by category, separate from the Learn path. Read-only.

Learners answer the returned questions with the existing POST /questions/{id}/answer, so scoring, XP,
idempotency, Feature 07 mastery and the dashboard are untouched. Categories are derived from the question
type; there is no stored category. Eligible questions are exactly the ones that answer endpoint accepts:
published, non-challenge, in a unit the learner can open AND has started.
"""
import uuid
from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.models.progress import QuestionAnswer
from app.models.question import Question
from app.models.user import User
from app.schemas.practice import PracticeCategory, PracticeIndex, PracticeSet
from app.services import content
from app.services.speaking_scenarios import SCENARIOS
from app.services import progress as progress_service

DEFAULT_LIMIT = 10
MAX_LIMIT = 20

# Category -> question types. "mixed" is every type below; "speaking" is a fixed placeholder (no Gemini here).
CATEGORY_TYPES: dict[str, tuple[str, ...]] = {
    "vocabulary": ("multiple_choice", "image_selection", "listening", "matching"),
    "translation": ("drag_drop", "sentence_ordering"),
    "grammar": ("fill_blank",),
}
MIXED_ORDER = ("vocabulary", "translation", "grammar")  # round-robin order for "mixed"
CATEGORIES = (*MIXED_ORDER, "mixed")
LISTED_ORDER = ("mixed", "vocabulary", "translation", "grammar")
SPEAKING = "speaking"
_TYPE_TO_CATEGORY = {t: category for category, types in CATEGORY_TYPES.items() for t in types}
_EPOCH = datetime.min.replace(tzinfo=timezone.utc)


def _eligible(db: Session, user: User) -> list[tuple]:
    """(question id, unit position, sort_order, type) of every eligible question."""
    states = progress_service.unit_states(db, user)
    open_units = progress_service.open_unit_ids(states)
    if not open_units:
        return []
    position = {unit_id: index for index, unit_id in enumerate(states)}
    rows = db.execute(
        select(Question.id, Question.unit_id, Question.sort_order, Question.type).where(
            Question.is_published,
            Question.is_challenge.is_(False),
            Question.unit_id.in_(open_units),
            Question.type.in_(list(_TYPE_TO_CATEGORY)),
        )
    )
    return [(qid, position[unit_id], sort_order, qtype) for qid, unit_id, sort_order, qtype in rows]


def _last_answered(db: Session, user: User, ids: list[uuid.UUID]) -> dict[uuid.UUID, datetime]:
    if not ids:
        return {}
    rows = db.execute(
        select(QuestionAnswer.question_id, func.max(QuestionAnswer.created_at))
        .where(QuestionAnswer.user_id == user.id, QuestionAnswer.submission_id.is_not(None), QuestionAnswer.question_id.in_(ids))
        .group_by(QuestionAnswer.question_id)
    )
    return {qid: _utc(at) for qid, at in rows}


def _utc(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def _ordered_by_category(db: Session, user: User) -> dict[str, list[uuid.UUID]]:
    """Eligible question ids per category, each list in serving order: never answered first, then least
    recently answered, then path position, question order and id (fully deterministic)."""
    eligible = _eligible(db, user)
    last = _last_answered(db, user, [row[0] for row in eligible])
    ordered: dict[str, list[uuid.UUID]] = {c: [] for c in MIXED_ORDER}
    for qid, unit_position, sort_order, qtype in sorted(
        eligible,
        key=lambda r: (r[0] in last, last.get(r[0], _EPOCH), r[1], r[2], str(r[0])),
    ):
        ordered[_TYPE_TO_CATEGORY[qtype]].append(qid)
    return ordered


def _interleave(lists: dict[str, list[uuid.UUID]]) -> list[uuid.UUID]:
    """Round-robin across the categories (vocabulary, translation, grammar), skipping exhausted ones."""
    queues = [list(lists[c]) for c in MIXED_ORDER]
    out: list[uuid.UUID] = []
    while any(queues):
        for queue in queues:
            if queue:
                out.append(queue.pop(0))
    return out


def get_index(db: Session, user: User, speaking_available: bool = False) -> PracticeIndex:
    ordered = _ordered_by_category(db, user)
    counts = {c: len(ordered[c]) for c in MIXED_ORDER}
    counts["mixed"] = sum(counts.values())
    categories = [PracticeCategory(key=c, available_count=counts[c]) for c in LISTED_ORDER]
    if speaking_available:  # a Gemini key is configured: the scenarios can be started with POST /speaking/session
        categories.append(PracticeCategory(key=SPEAKING, available_count=len(SCENARIOS), available=True))
    else:
        categories.append(PracticeCategory(key=SPEAKING, available_count=0, available=False, reason="coming_soon"))
    return PracticeIndex(categories=categories)


def get_set(db: Session, user: User, category: str, limit: int = DEFAULT_LIMIT) -> PracticeSet:
    from fastapi import HTTPException  # local import keeps the service importable without the web layer in tooling

    if category not in CATEGORIES:  # includes "speaking": it is listed but has no exercises here
        raise HTTPException(404, "Practice category not found")
    limit = max(1, min(limit, MAX_LIMIT))
    ordered = _ordered_by_category(db, user)
    pool = _interleave(ordered) if category == "mixed" else ordered[category]
    chosen = pool[:limit]
    questions: dict[uuid.UUID, Question] = {}
    if chosen:
        questions = {q.id: q for q in db.scalars(select(Question).where(Question.id.in_(chosen)).options(selectinload(Question.options)))}
    interface = content._interface_code(user)
    return PracticeSet(
        category=category,
        available_count=len(pool),
        questions=[content._question_out(questions[qid], interface) for qid in chosen],
    )



    
  
 