"""Server-side answer validation and evaluation.

The question type always comes from the database, never from the client. Malformed input (wrong shape for
the type, foreign or duplicate option ids, impossible counts) is a 422. A well-formed but wrong answer is
simply "incorrect". Solution data (is_correct, correct_position, match_key) is read here and never returned.
"""
import hashlib
import json
import uuid

from fastapi import HTTPException

from app.models.question import Question
from app.schemas.progress import AnswerPayload

SINGLE_CHOICE = ("multiple_choice", "image_selection", "listening")
TILES = ("drag_drop", "sentence_ordering", "fill_blank")
MATCHING = ("matching",)


def _bad(message: str) -> HTTPException:
    return HTTPException(422, message)


def canonical_answer(answer: AnswerPayload) -> dict:
    """Stable representation of an answer (used for storage and the idempotency fingerprint)."""
    if answer.option_id is not None:
        return {"option_id": str(answer.option_id)}
    if answer.option_ids is not None:
        return {"option_ids": [str(i) for i in answer.option_ids]}
    pairs = sorted(({"left_id": str(p.left_id), "right_id": str(p.right_id)} for p in answer.pairs), key=lambda p: p["left_id"])
    return {"pairs": pairs}


def fingerprint(payload) -> str:
    return hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def answer_fingerprint(question_id: uuid.UUID, answer: AnswerPayload) -> str:
    return fingerprint({"question_id": str(question_id), "answer": canonical_answer(answer)})


def evaluate(question: Question, answer: AnswerPayload) -> bool:
    """Return True/False for a well-formed answer; raise 422 for a malformed one."""
    options = {o.id: o for o in question.options}

    if question.type in SINGLE_CHOICE:
        if answer.option_id is None:
            raise _bad("This question expects a single option_id")
        option = options.get(answer.option_id)
        if option is None:
            raise _bad("Unknown option for this question")
        return bool(option.is_correct)

    if question.type in TILES:
        if answer.option_ids is None:
            raise _bad("This question expects an ordered list of option_ids")
        ids = answer.option_ids
        if len(ids) > len(options):
            raise _bad("Too many options in the answer")
        if len(set(ids)) != len(ids):
            raise _bad("Duplicate options in the answer")
        if any(i not in options for i in ids):
            raise _bad("Unknown option for this question")
        expected = [o.id for o in sorted((o for o in options.values() if o.correct_position is not None), key=lambda o: o.correct_position)]
        return list(ids) == expected

    if question.type in MATCHING:
        if answer.pairs is None:
            raise _bad("This question expects pairs")
        left = {i: o for i, o in options.items() if o.side == "left"}
        right = {i: o for i, o in options.items() if o.side == "right"}
        pairs = answer.pairs
        if len(pairs) != len(left):
            raise _bad("Provide exactly one pair for each left item")
        left_ids = [p.left_id for p in pairs]
        right_ids = [p.right_id for p in pairs]
        if len(set(left_ids)) != len(left_ids) or len(set(right_ids)) != len(right_ids):
            raise _bad("Duplicate options in the answer")
        if any(i not in left for i in left_ids) or any(i not in right for i in right_ids):
            raise _bad("Unknown option for this question")
        return all(left[p.left_id].match_key == right[p.right_id].match_key for p in pairs)

    raise _bad("Unsupported question type")
