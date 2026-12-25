from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Level = Literal["A1", "A2", "B1", "B2", "C1", "C2"]
ScenarioId = Literal["restaurant", "daily", "introduce", "travel", "shopping", "workplace", "interview", "free"]
ID_PATTERN = r"^[a-z][a-z0-9-]{1,40}$"  # character and quest ids: validated against our own tables, never trusted
LANGUAGE_CODE_PATTERN = r"^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?$"


class SpeakingSessionRequest(BaseModel):
    """A scenario, plus optionally the speaking language and level. The model and the instructions always come from the server.

    `language` is the CONVERSATION language for this session only. It never changes the learner's saved learning language or
    interface language. Without it the saved learning language is used, exactly as before.
    """

    model_config = ConfigDict(extra="forbid")

    scenario: ScenarioId
    language: str | None = Field(default=None, pattern=LANGUAGE_CODE_PATTERN, max_length=12)
    level: Level | None = None
    character: str | None = Field(default=None, pattern=ID_PATTERN, max_length=41)  # who to talk to (a CHARACTERS id)
    quest: str | None = Field(default=None, pattern=ID_PATTERN, max_length=41)  # a guided quest (a QUESTS id); sets the character and topic


class ScenarioOut(BaseModel):
    id: str
    title: str
    description: str


class ScenarioList(BaseModel):
    # False when no Gemini key is configured: the rest of the app is unaffected.
    available: bool
    scenarios: list[ScenarioOut]


class AudioFormats(BaseModel):
    input: str
    output: str


class CapabilitiesOut(BaseModel):
    """What we can honestly say about a language. `documented` = Google lists it; `verified_by_lingotrack` = we ran a real audio test."""

    status: Literal["documented", "unsupported"]
    input_recognition: Literal["documented", "unsupported"]
    audio_output: Literal["documented", "unsupported"]
    text_transcript: Literal["documented", "unsupported"]
    verified_by_lingotrack: bool
    note: str


class SpeakingLanguageOut(BaseModel):
    code: str
    name: str
    native_name: str
    flag: str | None
    script: str | None
    text_direction: Literal["ltr", "rtl"] = "ltr"
    supported: bool
    is_saved_learning_language: bool
    is_interface_language: bool
    capabilities: CapabilitiesOut


class SpeakingDefaults(BaseModel):
    language: str
    level: Level
    scenario: str


class SpeakingOptions(BaseModel):
    available: bool
    languages: list[SpeakingLanguageOut]
    scenarios: list[ScenarioOut]
    levels: list[Level]
    defaults: SpeakingDefaults
    fallback_language: str  # the best supported choice if a learner picks a language that cannot be used
    provider_doc_url: str
    language_is_chosen_by_instruction: bool = True  # the native-audio model infers the language; the session instructions enforce it


class CharacterOut(BaseModel):
    id: str
    name: str
    title: str
    description: str
    personality: str
    style: str
    topics: list[str]  # what to practise with this character
    scenarios: list[str]
    min_level: Level
    max_level: Level
    voice: str
    avatar: str


class RewardOut(BaseModel):
    xp: int
    # The reward is configuration only for now: awarding it needs session storage that has not been approved yet.
    awarded: bool = False


class QuestOut(BaseModel):
    id: str
    location_id: str
    title: str
    description: str
    level: Level
    character_id: str
    scenario: str
    objectives: list[str]
    completion: str
    vocabulary_topics: list[str]
    hints: list[str]
    reward: RewardOut
    min_learner_turns: int


class LocationOut(BaseModel):
    id: str
    name: str
    tagline: str
    description: str
    level_from: Level
    level_to: Level
    order: int
    recommended: bool  # matches the learner's saved level. Nothing is locked: the map never overrides proficiency.
    quests: list[QuestOut]


class AdventureOut(BaseModel):
    learner_level: Level
    recommended_location: str
    locations: list[LocationOut]
    characters: list[CharacterOut]
    default_character: str
    progress_tracking: bool = False  # in-progress / completed states need session storage that has not been approved yet


class SpeakingSessionOut(BaseModel):
    """Everything a browser needs to open ONE Live API session. `token` is a one-use, short-lived token, never the API key."""

    token: str
    websocket_url: str  # append  ?access_token=<token>
    model: str
    setup_message: dict  # the first message to send on the socket; the token already fixes the model and instructions
    scenario: ScenarioOut
    audio: AudioFormats
    expires_at: datetime  # the token stops working at this time (reconnect with session resumption before it)
    new_session_expires_at: datetime  # the socket must be opened before this time
    language: SpeakingLanguageOut | None = None
    level: Level | None = None
    start_cue: str = "Begin the conversation now."
    character: CharacterOut | None = None
    quest: QuestOut | None = None


# ---------------------------------------------------------------- end-of-session feedback
class FeedbackTurn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    speaker: Literal["learner", "tutor"]
    text: str = Field(max_length=600)


class FeedbackRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    language: str = Field(pattern=LANGUAGE_CODE_PATTERN, max_length=12)
    level: Level
    scenario: ScenarioId
    duration_seconds: int = Field(ge=0, le=3600)
    turns: list[FeedbackTurn] = Field(max_length=60)
    character: str | None = Field(default=None, pattern=ID_PATTERN, max_length=41)
    quest: str | None = Field(default=None, pattern=ID_PATTERN, max_length=41)
    client_session_id: str | None = Field(default=None, pattern=r"^[A-Za-z0-9._-]{4,80}$", max_length=80)


class UsefulPhrase(BaseModel):
    text: str = Field(max_length=200)
    meaning: str = Field(default="", max_length=200)


class Correction(BaseModel):
    original: str = Field(max_length=300)
    better: str = Field(max_length=300)
    explanation: str = Field(default="", max_length=300)
    category: str = Field(default="", max_length=40)  # e.g. grammar, word choice, word order, tense
    example: str = Field(default="", max_length=300)  # one more sentence that uses the corrected form


class ObjectiveResult(BaseModel):
    text: str = Field(max_length=200)  # always our own objective text, never the model's
    met: bool
    evidence: str = Field(default="", max_length=200)  # a quote from what the learner said; empty when not met


class PracticeItem(BaseModel):
    """One short exercise built from the learner's own mistakes: say `target` out loud (the existing Say-it drill checks it)."""

    kind: Literal["say"] = "say"
    prompt: str = Field(default="", max_length=200)  # what to do, in the learner's own language
    target: str = Field(max_length=300)  # the sentence to say, in the practice language
    hint: str = Field(default="", max_length=200)


class FocusArea(BaseModel):
    """A kind of mistake that came up more than once in THIS session (there is no stored history to compare with)."""

    category: str = Field(max_length=40)
    count: int = Field(ge=2, le=20)


class FeedbackSummary(BaseModel):
    useful_phrases: list[UsefulPhrase] = Field(default_factory=list, max_length=8)
    corrections: list[Correction] = Field(default_factory=list, max_length=8)
    improved_sentences: list[str] = Field(default_factory=list, max_length=6)
    next_practice: str = Field(default="", max_length=400)
    vocabulary_used: list[str] = Field(default_factory=list, max_length=12)  # words the learner actually said
    new_vocabulary: list[UsefulPhrase] = Field(default_factory=list, max_length=6)  # words worth learning next
    fluency: str = Field(default="", max_length=400)  # observations from the transcript only (not audio)
    comprehension: str = Field(default="", max_length=300)  # only when the learner answered questions
    objectives: list[ObjectiveResult] = Field(default_factory=list, max_length=8)  # quests only
    quest_completed: bool | None = None  # None when this was not a quest
    focus_areas: list[FocusArea] = Field(default_factory=list, max_length=6)
    practice: list[PracticeItem] = Field(default_factory=list, max_length=4)


class NextActivity(BaseModel):
    kind: Literal["quest", "retry-quest", "free", "practice"]
    quest_id: str | None = None  # for quest / retry-quest


class FeedbackOut(BaseModel):
    available: bool  # False when no text model is configured or it failed: the app then shows only duration and turns
    learner_turns: int
    duration_seconds: int
    summary: FeedbackSummary | None = None
    next_activity: NextActivity | None = None  # decided by the server from facts (the quest result, the saved level), not by the model
    pronunciation: None = None  # never scored: the pipeline has no reliable pronunciation assessment, a transcript is not enough
    note: str


# ---------------------------------------------------------------- the multi-agent review stream
AgentName = Literal["analyst", "quest", "practice", "coach"]


class AgentEvent(BaseModel):
    """What one agent reports to the page when it finishes. `data` holds only that agent's own part of the review."""

    agent: AgentName
    status: Literal["done", "failed", "skipped"]
    note: str = ""
    data: dict | None = None


# ---------------------------------------------------------------- persistent speaking journal
JournalMode = Literal["free", "quest"]
JournalStatus = Literal["pending", "processing", "completed", "failed"]
CLIENT_SESSION_ID_PATTERN = r"^[A-Za-z0-9._-]{4,80}$"


class JournalCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    client_session_id: str = Field(pattern=CLIENT_SESSION_ID_PATTERN, min_length=4, max_length=80)
    language: str = Field(pattern=LANGUAGE_CODE_PATTERN, max_length=12)
    level: Level
    scenario: ScenarioId
    duration_seconds: int = Field(ge=0, le=3600)
    turns: list[FeedbackTurn] = Field(max_length=60)
    character: str | None = Field(default=None, pattern=ID_PATTERN, max_length=41)
    quest: str | None = Field(default=None, pattern=ID_PATTERN, max_length=41)
    finished_at: datetime | None = None


class SpeakingJournalEntryOut(BaseModel):
    id: str
    client_session_id: str
    language_code: str
    language_name: str
    level: Level
    scenario: ScenarioId
    mode: JournalMode
    character_id: str | None
    quest_id: str | None
    duration_seconds: int
    learner_turns: int
    turns: list[FeedbackTurn]
    status: JournalStatus
    agent_states: dict | None = None
    feedback: FeedbackOut | None = None
    error_message: str | None = None
    finished_at: datetime
    created_at: datetime
    updated_at: datetime


class SpeakingJournalListOut(BaseModel):
    items: list[SpeakingJournalEntryOut]
    total: int
