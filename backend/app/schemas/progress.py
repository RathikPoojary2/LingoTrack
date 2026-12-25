"""Request/response schemas for answers, challenges, progress and vocabulary history.

Requests use extra="forbid": a client cannot send a score, correctness, pass flag, user id, role or lock
state. Responses are allow-lists and never contain solution data (is_correct, correct_position, match_key).
"""
import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

UnitStatus = Literal["locked", "available", "in_progress", "completed"]
Result = Literal["correct", "incorrect"]


# --- requests ---------------------------------------------------------------------------------------

class MatchPair(BaseModel):
    model_config = ConfigDict(extra="forbid")

    left_id: uuid.UUID
    right_id: uuid.UUID


class AnswerPayload(BaseModel):
    """Exactly one of the three shapes. Which one is acceptable depends on the question type (decided server-side)."""

    model_config = ConfigDict(extra="forbid")

    option_id: uuid.UUID | None = None
    option_ids: list[uuid.UUID] | None = Field(default=None, min_length=1, max_length=50)
    pairs: list[MatchPair] | None = Field(default=None, min_length=1, max_length=50)

    @model_validator(mode="after")
    def _exactly_one_shape(self):
        provided = [name for name in ("option_id", "option_ids", "pairs") if getattr(self, name) is not None]
        if len(provided) != 1:
            raise ValueError("provide exactly one of option_id, option_ids or pairs")
        return self


class AnswerRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    submission_id: uuid.UUID = Field(description="Client-generated UUID. Retrying with the same id is safe.")
    answer: AnswerPayload


class ChallengeAnswer(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question_id: uuid.UUID
    answer: AnswerPayload


class ChallengeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    attempt_id: uuid.UUID = Field(description="Client-generated UUID. Retrying with the same id is safe.")
    answers: list[ChallengeAnswer] = Field(min_length=1, max_length=100)


# --- responses --------------------------------------------------------------------------------------

class AnswerResult(BaseModel):
    result: Result
    explanation: str | None
    xp_awarded: int
    attempt_number: int


class QuestionResult(BaseModel):
    question_id: uuid.UUID
    result: Result
    explanation: str | None


class NextUnit(BaseModel):
    id: uuid.UUID
    title: str


class ChallengeResult(BaseModel):
    attempt_number: int
    correct_count: int
    total_count: int
    percent: int
    passed: bool
    pass_threshold_percent: int
    xp_awarded: int
    next_unit: NextUnit | None
    # Per-question feedback is only released for a passing attempt. A failed attempt returns None, so the
    # challenge cannot be solved by elimination across unlimited retakes.
    results: list[QuestionResult] | None


class LastScore(BaseModel):
    correct: int
    total: int
    percent: int


class UnitProgressItem(BaseModel):
    unit_id: uuid.UUID
    slug: str
    title: str
    section_id: uuid.UUID
    section_title: str
    status: UnitStatus
    is_locked: bool
    passed: bool
    attempts_count: int
    last_score: LastScore | None
    challenge_question_count: int


class CourseProgress(BaseModel):
    course_id: uuid.UUID
    title: str
    level: str
    units_total: int
    units_completed: int
    percent_complete: int
    units: list[UnitProgressItem]


class ProgressOut(BaseModel):
    courses: list[CourseProgress]


class VocabularyHistoryItem(BaseModel):
    id: uuid.UUID
    word: str
    pronunciation: str | None
    audio_ref: str | None
    meaning: str | None
    meaning_language: str | None
    is_fallback: bool
    # Derived from the learner's practice/revision answers (Feature 07); never from challenge answers.
    status: Literal["mastered", "learning", "needs_review"]
    last_reviewed_at: datetime | None


class VocabularyPage(BaseModel):
    items: list[VocabularyHistoryItem]
    total: int
    limit: int
    offset: int


# --- cross-device lesson checkpoints ---------------------------------------------------------------

CheckpointStage = Literal["intro", "vocab", "speak", "sentences", "practice", "challenge"]


class CheckpointPracticeSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")

    total: int = Field(ge=0, le=500)
    correct: int = Field(ge=0, le=500)
    xp: int = Field(ge=0, le=5000)


class CheckpointPracticeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    index: int = Field(default=0, ge=0, le=500)
    xp: int = Field(default=0, ge=0, le=5000)
    correct_ids: list[uuid.UUID] = Field(default_factory=list, max_length=200)
    eliminated_by_question: dict[uuid.UUID, list[uuid.UUID]] = Field(default_factory=dict)
    last_submission_id: uuid.UUID | None = None


class CheckpointChallengeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    started: bool = False
    index: int = Field(default=0, ge=0, le=200)
    answers: dict[uuid.UUID, AnswerPayload] = Field(default_factory=dict)


class LessonCheckpointIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    step: CheckpointStage
    vocab_index: int = Field(default=0, ge=0, le=500)
    speak_started: bool = False
    speak_index: int = Field(default=0, ge=0, le=50)
    practice: CheckpointPracticeIn | None = None
    practice_summary: CheckpointPracticeSummary | None = None
    challenge: CheckpointChallengeIn | None = None


class CheckpointSaveRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    base_version: int = Field(ge=0)
    checkpoint: LessonCheckpointIn


class CheckpointPracticeFeedbackOut(BaseModel):
    question_id: uuid.UUID
    submission_id: uuid.UUID
    answer: AnswerPayload
    result: AnswerResult


class CheckpointPracticeOut(BaseModel):
    index: int
    xp: int
    correct_ids: list[uuid.UUID]
    eliminated_by_question: dict[uuid.UUID, list[uuid.UUID]]
    feedback: CheckpointPracticeFeedbackOut | None = None


class CheckpointChallengeOut(BaseModel):
    started: bool
    index: int
    answers: dict[uuid.UUID, AnswerPayload]


class LessonCheckpointOut(BaseModel):
    step: CheckpointStage
    vocab_index: int
    speak_started: bool
    speak_index: int
    practice: CheckpointPracticeOut | None = None
    practice_summary: CheckpointPracticeSummary | None = None
    challenge: CheckpointChallengeOut | None = None


class CheckpointStateOut(BaseModel):
    unit_id: uuid.UUID
    course_id: uuid.UUID
    language_code: str
    version: int
    updated_at: datetime | None
    passed: bool
    checkpoint: LessonCheckpointOut | None


class CheckpointSyncOut(CheckpointStateOut):
    applied: bool
    conflict: bool
