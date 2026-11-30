import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel

from app.schemas.content import QuestionOut

WordStatus = Literal["mastered", "learning", "needs_review"]


class RevisionSummary(BaseModel):
    # Status counts cover every word the learner has met; due_count only counts due words that can be asked about.
    needs_review: int
    learning: int
    mastered: int
    total_words: int
    due_count: int


class RevisionWord(BaseModel):
    # No meaning here on purpose: a question in the same response may ask for it.
    id: uuid.UUID
    word: str
    status: WordStatus
    last_reviewed_at: datetime | None


class RevisionOut(BaseModel):
    summary: RevisionSummary
    words: list[RevisionWord]
    questions: list[QuestionOut]
