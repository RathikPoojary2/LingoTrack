"""Admin-only schemas (mvp section 20). Unlike the learner schemas these DO carry answer data, so they must only be
returned from routes protected by `require_admin`."""
import re
import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, field_validator, model_validator

from app.schemas.content import QuestionType
from app.schemas.language import LanguageBrief
from app.schemas.onboarding import Level

SLUG = r"^[a-z0-9]+(-[a-z0-9]+)*$"
Short = Annotated[str, Field(min_length=1, max_length=200)]
Ref = Annotated[str, Field(min_length=1, max_length=500)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


# --- users -------------------------------------------------------------------------------------------------------

class AdminUserItem(BaseModel):
    id: uuid.UUID
    name: str
    email: str
    role: str
    status: str
    onboarding_completed: StrictBool
    interface_language: LanguageBrief | None
    learning_language: LanguageBrief | None
    level: str | None
    xp_total: int
    current_streak: int
    longest_streak: int
    units_completed: int
    created_at: datetime
    last_active_at: datetime


class CourseProgressBrief(BaseModel):
    units_completed: int
    units_total: int
    percent: int


class AdminUserDetail(AdminUserItem):
    daily_goal_xp: int | None
    words_encountered: int
    words_mastered: int
    answers_total: int
    achievements_earned: int
    course_progress: CourseProgressBrief | None


class AdminUserPage(BaseModel):
    items: list[AdminUserItem]
    total: int
    limit: int
    offset: int


class StatusUpdate(Strict):
    status: Literal["active", "disabled"]


# --- languages ----------------------------------------------------------------------------------------------------

class AdminLanguage(BaseModel):
    code: str
    name: str
    native_name: str
    flag: str | None
    interface_sentence: str | None
    is_interface_language: StrictBool
    is_learning_language: StrictBool
    is_active: StrictBool
    sort_order: int
    locale: str | None = None
    text_direction: Literal["ltr", "rtl"] = "ltr"
    interface_users: int
    learning_users: int


class LanguageCreate(Strict):
    code: str = Field(pattern=r"^[a-z]{2,3}$")
    name: Short
    native_name: Short
    flag: str | None = Field(default=None, max_length=16)
    interface_sentence: str | None = Field(default=None, min_length=1, max_length=200)
    is_interface_language: StrictBool = False
    is_learning_language: StrictBool = False
    is_active: StrictBool = True
    sort_order: int = Field(default=0, ge=0, le=10000)
    locale: str | None = Field(default=None, pattern=r"^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$", max_length=16)
    text_direction: Literal["ltr", "rtl"] = "ltr"


class LanguageUpdate(Strict):
    name: Short | None = None
    native_name: Short | None = None
    flag: str | None = Field(default=None, max_length=16)
    interface_sentence: str | None = Field(default=None, min_length=1, max_length=200)
    is_interface_language: StrictBool | None = None
    is_learning_language: StrictBool | None = None
    is_active: StrictBool | None = None
    sort_order: int | None = Field(default=None, ge=0, le=10000)
    locale: str | None = Field(default=None, pattern=r"^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$", max_length=16)
    text_direction: Literal["ltr", "rtl"] | None = None


# --- courses, sections, units ---------------------------------------------------------------------------------------

class CourseCreate(Strict):
    slug: str = Field(pattern=SLUG, max_length=100)
    language_code: str = Field(pattern=r"^[a-z]{2,3}$")
    level: Level
    title: Short
    description: str | None = Field(default=None, max_length=5000)
    is_published: StrictBool = False


class CourseUpdate(Strict):
    language_code: str | None = Field(default=None, pattern=r"^[a-z]{2,3}$")
    level: Level | None = None
    title: Short | None = None
    description: str | None = Field(default=None, max_length=5000)
    is_published: StrictBool | None = None


class SectionCreate(Strict):
    slug: str = Field(pattern=SLUG, max_length=100)
    title: Short
    goal: str | None = Field(default=None, max_length=2000)
    sort_order: int | None = Field(default=None, ge=1, le=10000)
    is_published: StrictBool = False


class SectionUpdate(Strict):
    title: Short | None = None
    goal: str | None = Field(default=None, max_length=2000)
    sort_order: int | None = Field(default=None, ge=1, le=10000)
    is_published: StrictBool | None = None


class UnitCreate(Strict):
    slug: str = Field(pattern=SLUG, max_length=100)
    title: Short
    goal: str | None = Field(default=None, max_length=2000)
    intro: str | None = Field(default=None, max_length=10000)
    illustration_ref: Ref | None = None
    sort_order: int | None = Field(default=None, ge=1, le=10000)
    pass_threshold_percent: int = Field(default=70, ge=1, le=100)
    is_published: StrictBool = False


class UnitUpdate(Strict):
    title: Short | None = None
    goal: str | None = Field(default=None, max_length=2000)
    intro: str | None = Field(default=None, max_length=10000)
    illustration_ref: Ref | None = None
    sort_order: int | None = Field(default=None, ge=1, le=10000)
    pass_threshold_percent: int | None = Field(default=None, ge=1, le=100)
    is_published: StrictBool | None = None


class AdminUnit(BaseModel):
    id: uuid.UUID
    section_id: uuid.UUID
    slug: str
    title: str
    goal: str | None
    intro: str | None
    illustration_ref: str | None
    sort_order: int
    pass_threshold_percent: int
    is_published: StrictBool
    vocabulary_count: int
    sentences_count: int
    questions_total: int
    questions_published: int


class AdminSection(BaseModel):
    id: uuid.UUID
    course_id: uuid.UUID
    slug: str
    title: str
    goal: str | None
    sort_order: int
    is_published: StrictBool
    units: list[AdminUnit]


class AdminCourse(BaseModel):
    id: uuid.UUID
    slug: str
    language_code: str
    level: str
    title: str
    description: str | None
    is_published: StrictBool
    sections_count: int
    units_count: int
    created_at: datetime
    updated_at: datetime


class AdminCourseTree(AdminCourse):
    sections: list[AdminSection]


# --- vocabulary and sentences -----------------------------------------------------------------------------------------

Meanings = dict[Annotated[str, Field(pattern=r"^[a-z]{2,3}$")], Annotated[str, Field(min_length=1, max_length=300)]]
Translations = dict[Annotated[str, Field(pattern=r"^[a-z]{2,3}$")], Annotated[str, Field(min_length=1, max_length=2000)]]


class VocabularyCreate(Strict):
    word: Short
    pronunciation: str | None = Field(default=None, max_length=200)
    image_ref: Ref | None = None
    audio_ref: Ref | None = None
    sort_order: int | None = Field(default=None, ge=1, le=10000)
    meanings: Meanings = Field(description="Meaning per interface language. English ('en') is required: it is the fallback.")

    @field_validator("meanings")
    @classmethod
    def _english_required(cls, value):
        if "en" not in value:
            raise ValueError("an English ('en') meaning is required")
        return value


class VocabularyUpdate(Strict):
    word: Short | None = None
    pronunciation: str | None = Field(default=None, max_length=200)
    image_ref: Ref | None = None
    audio_ref: Ref | None = None
    sort_order: int | None = Field(default=None, ge=1, le=10000)
    meanings: Meanings | None = Field(default=None, description="Languages given are added or replaced; others are kept.")


class AdminVocabulary(BaseModel):
    id: uuid.UUID
    unit_id: uuid.UUID
    word: str
    pronunciation: str | None
    image_ref: str | None
    audio_ref: str | None
    sort_order: int
    meanings: dict[str, str]


class SentenceCreate(Strict):
    text: Annotated[str, Field(min_length=1, max_length=2000)]
    audio_ref: Ref | None = None
    sort_order: int | None = Field(default=None, ge=1, le=10000)
    translations: Translations

    @field_validator("translations")
    @classmethod
    def _english_required(cls, value):
        if "en" not in value:
            raise ValueError("an English ('en') translation is required")
        return value


class SentenceUpdate(Strict):
    text: Annotated[str, Field(min_length=1, max_length=2000)] | None = None
    audio_ref: Ref | None = None
    sort_order: int | None = Field(default=None, ge=1, le=10000)
    translations: Translations | None = None


class AdminSentence(BaseModel):
    id: uuid.UUID
    unit_id: uuid.UUID
    text: str
    audio_ref: str | None
    sort_order: int
    translations: dict[str, str]


# --- questions -----------------------------------------------------------------------------------------------------------

class OptionIn(Strict):
    id: uuid.UUID | None = Field(default=None, description="Existing option id to keep (preserves stored learner answers).")
    text: Annotated[str, Field(min_length=1, max_length=500)]
    is_correct: StrictBool = False
    correct_position: int | None = Field(default=None, ge=1, le=50)
    side: Literal["left", "right"] | None = None
    match_key: str | None = Field(default=None, min_length=1, max_length=100)
    image_ref: Ref | None = None
    audio_ref: Ref | None = None


class QuestionFields(Strict):
    type: QuestionType
    prompt: Annotated[str, Field(min_length=1, max_length=2000)]
    hint: str | None = Field(default=None, max_length=1000)
    explanation: str | None = Field(default=None, max_length=2000)
    difficulty: int = Field(default=1, ge=1, le=3)
    is_challenge: StrictBool = False
    is_published: StrictBool = False
    prompt_image_ref: Ref | None = None
    prompt_audio_ref: Ref | None = None
    text_language_code: str = Field(default="en", pattern=r"^[a-z]{2,3}$")
    options: list[OptionIn] = Field(min_length=2, max_length=30)
    vocabulary_ids: list[uuid.UUID] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def _unique_vocabulary(self):
        if len(set(self.vocabulary_ids)) != len(self.vocabulary_ids):
            raise ValueError("vocabulary_ids must not contain duplicates")
        return self


class QuestionCreate(QuestionFields):
    unit_id: uuid.UUID


class QuestionReplace(QuestionFields):
    """Full replacement of the question's content (the unit cannot change)."""


class PublishUpdate(Strict):
    is_published: StrictBool


class AdminOption(BaseModel):
    id: uuid.UUID
    text: str
    is_correct: StrictBool
    correct_position: int | None
    side: str | None
    match_key: str | None
    image_ref: str | None
    audio_ref: str | None


class AdminQuestion(BaseModel):
    id: uuid.UUID
    unit_id: uuid.UUID
    unit_slug: str
    type: str
    prompt: str
    hint: str | None
    explanation: str | None
    difficulty: int
    is_challenge: StrictBool
    is_published: StrictBool
    prompt_image_ref: str | None
    prompt_audio_ref: str | None
    text_language_code: str
    sort_order: int
    options: list[AdminOption]
    vocabulary_ids: list[uuid.UUID]
    answers_count: int


class AdminQuestionPage(BaseModel):
    items: list[AdminQuestion]
    total: int
    limit: int
    offset: int


# --- overview and analytics ----------------------------------------------------------------------------------------------

class Overview(BaseModel):
    users_total: int
    learners: int
    admins: int
    disabled_users: int
    active_users_30d: int
    languages_active: int
    courses_total: int
    courses_published: int
    units_total: int
    units_published: int
    vocabulary_total: int
    questions_total: int
    questions_published: int


class DayCount(BaseModel):
    date: date
    count: int


class ActiveSummary(BaseModel):
    daily: int
    weekly: int
    monthly: int


class LanguagePopularity(BaseModel):
    language_code: str
    name: str
    learners: int


class UnitCompletion(BaseModel):
    unit_id: uuid.UUID
    title: str
    course_slug: str
    started: int
    passed: int
    completion_rate_percent: int


class CourseCompletion(BaseModel):
    course_id: uuid.UUID
    title: str
    learners_started: int
    learners_completed: int
    completion_rate_percent: int


class PracticeStats(BaseModel):
    answers_total: int
    correct_answers: int
    accuracy_percent: int
    learners: int
    answers_per_day: list[DayCount]


class TypePerformance(BaseModel):
    type: str
    answers: int
    correct: int
    accuracy_percent: int


class HardQuestion(BaseModel):
    question_id: uuid.UUID
    type: str
    prompt: str
    answers: int
    accuracy_percent: int


class Analytics(BaseModel):
    days: int
    from_date: date
    to_date: date
    new_users: list[DayCount]
    active_users: list[DayCount]
    active_summary: ActiveSummary
    popular_learning_languages: list[LanguagePopularity]
    unit_completion: list[UnitCompletion]
    course_completion: list[CourseCompletion]
    practice: PracticeStats
    exercise_performance: list[TypePerformance]
    hardest_questions: list[HardQuestion]
