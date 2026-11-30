from typing import Literal

from pydantic import BaseModel

from app.schemas.content import QuestionOut

PracticeCategoryKey = Literal["mixed", "vocabulary", "translation", "grammar", "speaking"]


class PracticeCategory(BaseModel):
    key: PracticeCategoryKey
    available_count: int
    # Only set for the fixed "speaking" placeholder; the index endpoint drops None fields so the other
    # categories keep the two-key shape {key, available_count}.
    available: bool | None = None
    reason: str | None = None


class PracticeIndex(BaseModel):
    categories: list[PracticeCategory]


class PracticeSet(BaseModel):
    category: Literal["mixed", "vocabulary", "translation", "grammar"]
    # Eligible exercises in this category right now (not limited by `limit`).
    available_count: int
    questions: list[QuestionOut]
