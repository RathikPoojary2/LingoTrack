"""Learner-facing content schemas.

SECURITY: these models are an allow-list. Answer data (is_correct, correct_position, match_key,
explanation) is deliberately absent and must never be added here.
"""
import uuid
from typing import Literal

from pydantic import BaseModel, ConfigDict

from app.schemas.language import LanguageBrief

QuestionType = Literal[
    "multiple_choice", "image_selection", "listening", "drag_drop", "sentence_ordering", "fill_blank", "matching"
]


UnitStatus = Literal["locked", "available", "in_progress", "completed"]


class UnitSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    slug: str
    title: str
    goal: str | None
    illustration_ref: str | None
    sort_order: int
    # Added in Feature 05. Always computed on the server from the learner's saved progress.
    is_locked: bool
    status: UnitStatus


class SectionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    course_id: uuid.UUID
    slug: str
    title: str
    goal: str | None
    sort_order: int
    units: list[UnitSummary]


class CourseOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    slug: str
    title: str
    description: str | None
    level: str
    language: LanguageBrief


class CourseDetail(CourseOut):
    sections: list[SectionOut]


class VocabularyOut(BaseModel):
    id: uuid.UUID
    word: str
    pronunciation: str | None
    image_ref: str | None
    audio_ref: str | None
    meaning: str | None
    meaning_language: str | None
    is_fallback: bool


class SentenceOut(BaseModel):
    id: uuid.UUID
    text: str
    audio_ref: str | None
    translation: str | None
    translation_language: str | None
    is_fallback: bool


class UnitDetail(UnitSummary):
    section_id: uuid.UUID
    intro: str | None
    pass_threshold_percent: int
    challenge_question_count: int
    vocabulary: list[VocabularyOut]
    sentences: list[SentenceOut]


class OptionOut(BaseModel):
    id: uuid.UUID
    text: str
    image_ref: str | None
    audio_ref: str | None
    side: Literal["left", "right"] | None


class QuestionOut(BaseModel):
    id: uuid.UUID
    type: QuestionType
    prompt: str
    hint: str | None
    prompt_image_ref: str | None
    prompt_audio_ref: str | None
    difficulty: int
    is_challenge: bool
    text_language_code: str
    is_fallback: bool
    options: list[OptionOut]
