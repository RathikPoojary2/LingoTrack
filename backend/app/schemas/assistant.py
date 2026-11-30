from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.speaking import LANGUAGE_CODE_PATTERN

AssistantAction = Literal["explain", "translate", "grammar", "pronunciation", "examples", "ask"]
PageKind = Literal["lesson", "vocabulary", "revision", "practice", "speaking", "history", "other"]

MAX_SELECTION = 1000
MAX_QUESTION = 500
MAX_TURN = 800
MAX_HISTORY = 6


class AssistantContext(BaseModel):
    """What the learner was looking at. All of it is optional, short and treated as untrusted text by the prompt."""

    model_config = ConfigDict(extra="forbid")

    page: PageKind = "other"
    title: str | None = Field(default=None, max_length=120)
    objective: str | None = Field(default=None, max_length=200)
    surrounding: str | None = Field(default=None, max_length=600)


class AssistantTurn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Literal["user", "assistant"]
    text: str = Field(min_length=1, max_length=MAX_TURN)


class AssistantRequest(BaseModel):
    """One message to Lumo: a question about a piece of text the learner selected on a LingoTrack page, or just a chat message.

    `text_language` is the language of the SELECTED TEXT for this question only: it never changes the learner's saved settings.
    Without it the saved learning language is used. The answer language is always the learner's saved interface language.
    """

    model_config = ConfigDict(extra="forbid")

    selected_text: str | None = Field(default=None, max_length=MAX_SELECTION)  # none = a plain chat message with no selection
    action: AssistantAction
    question: str | None = Field(default=None, max_length=MAX_QUESTION)
    text_language: str | None = Field(default=None, pattern=LANGUAGE_CODE_PATTERN, max_length=12)
    context: AssistantContext | None = None
    history: list[AssistantTurn] = Field(default_factory=list, max_length=MAX_HISTORY)

    @field_validator("selected_text")
    @classmethod
    def _blank_selection_is_none(cls, value: str | None) -> str | None:
        return value if value and value.strip() else None

    @field_validator("question")
    @classmethod
    def _question_blank_is_none(cls, value: str | None) -> str | None:
        return value if value and value.strip() else None


class SpeakOut(BaseModel):
    """What the browser can read aloud with its own speech synthesis (nothing is generated or stored here)."""

    text: str
    language: str


class AssistantOut(BaseModel):
    action: AssistantAction
    answer: str
    text_language: str
    answer_language: str
    speak: SpeakOut | None = None
