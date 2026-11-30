"""Schemas for Language History: ingestion input, structured agent outputs, and learner/admin API responses."""
import re
import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

ClaimKind = Literal["fact", "interpretation", "quotation", "reconstruction", "uncertain"]
EVIDENCED_KINDS = ("fact", "interpretation", "quotation")  # these must cite approved sources
Transition = Literal["cut", "dissolve", "ink_to_river", "letters_to_map", "page_to_city", "manuscript_to_type", "portrait_to_scene"]


# ---- ingestion -------------------------------------------------------------------------------------------------------
class SourceIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    language_code: str = Field(min_length=2, max_length=10)
    era: str = Field(min_length=1, max_length=60)
    topic: str = Field(min_length=1, max_length=120)
    document_title: str = Field(min_length=1, max_length=200)
    source_title: str = Field(min_length=1, max_length=300)
    source_url: str = Field(min_length=8, max_length=2048)
    source_type: str = Field(min_length=1, max_length=40)
    license: str | None = Field(default=None, max_length=200)
    content_language: str = Field(default="en", min_length=2, max_length=10)
    content_text: str = Field(min_length=20, max_length=60000)

    @field_validator("source_url")
    @classmethod
    def _http_url(cls, value: str) -> str:
        if not re.match(r"^https?://", value):
            raise ValueError("source_url must be an http(s) link")
        return value


class SourceReview(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["approved", "rejected", "draft"]


# ---- agent outputs (validated before anything is stored) -----------------------------------------------------------------
class ResearchPoint(BaseModel):
    text: str = Field(min_length=3)
    refs: list[str] = Field(default_factory=list)
    evidence_type: Literal["primary", "scholarly", "uncertain"] = "scholarly"

    @field_validator("evidence_type", mode="before")
    @classmethod
    def _lenient_evidence_type(cls, value):
        # Research notes are advisory (the deterministic fact-check is the gate), so an unexpected label from a model
        # becomes "scholarly" instead of failing the whole run. Claim kinds in the script stay strict.
        return value if value in ("primary", "scholarly", "uncertain") else "scholarly"


class ResearchNotes(BaseModel):
    points: list[ResearchPoint] = Field(min_length=1)
    figures: list[str] = Field(default_factory=list)
    gaps: list[str] = Field(default_factory=list)
    disagreements: list[str] = Field(default_factory=list)


class ScriptClaim(BaseModel):
    text: str = Field(min_length=3)
    kind: ClaimKind
    refs: list[str] = Field(default_factory=list)


class ScriptScene(BaseModel):
    narration: str = Field(min_length=10)
    claims: list[ScriptClaim] = Field(min_length=1)
    dramatised: bool = False  # the scene contains invented/reconstructed speech or action


class Script(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    synopsis: str = Field(min_length=10)
    scenes: list[ScriptScene] = Field(min_length=1, max_length=14)


class VisualCharacter(BaseModel):
    name: str
    appearance_note: str = ""
    reference_note: str = ""  # which portrait/artefact/description the depiction is based on, if any


class VisualScene(BaseModel):
    @field_validator("transition", mode="before")
    @classmethod
    def _known_transition(cls, value):
        # A purely presentational label: an unknown name from a model falls back to a plain dissolve.
        allowed = ("cut", "dissolve", "ink_to_river", "letters_to_map", "page_to_city", "manuscript_to_type", "portrait_to_scene")
        return value if value in allowed else "dissolve"

    scene_index: int = Field(ge=0)
    location: str
    period: str
    characters: list[VisualCharacter] = Field(default_factory=list)
    camera: str
    lighting: str
    atmosphere: str = ""
    transition: Transition = "dissolve"
    asset_prompt: str


class VisualPlan(BaseModel):
    scenes: list[VisualScene] = Field(min_length=1)


class LlmClaimVerdict(BaseModel):
    scene: int
    claim: str
    supported: bool
    note: str = ""


class LlmReview(BaseModel):
    verdicts: list[LlmClaimVerdict] = Field(default_factory=list)


# ---- learner API ---------------------------------------------------------------------------------------------------------
class HistoryLanguage(BaseModel):
    code: str
    name: str
    native_name: str
    flag: str | None


class ProgressOut(BaseModel):
    position_s: float
    completed: bool
    updated_at: datetime


class EpisodeSummary(BaseModel):
    id: uuid.UUID
    title: str
    synopsis: str
    era: str
    runtime_s: int
    scene_count: int
    narration_language: str
    cover_ref: str | None
    progress: ProgressOut | None


class EpisodeLibrary(BaseModel):
    language: HistoryLanguage
    episodes: list[EpisodeSummary]
    continue_watching: uuid.UUID | None


class SubtitleSegment(BaseModel):
    start: float
    end: float
    text: str


class ClaimOut(BaseModel):
    text: str
    kind: ClaimKind
    citation_ids: list[str]


class SceneOut(BaseModel):
    id: uuid.UUID
    ord: int
    start_s: float  # offset of this scene within the whole episode
    duration_s: float
    narration: str
    subtitles: list[SubtitleSegment]
    visual: dict
    transition: str
    dramatised: bool
    claims: list[ClaimOut]
    audio_ref: str | None
    asset_ref: str | None


class CitationOut(BaseModel):
    id: str
    source_title: str
    document_title: str
    source_url: str
    source_type: str
    license: str | None
    excerpt: str


class EpisodeDetail(EpisodeSummary):
    scenes: list[SceneOut]
    citations: list[CitationOut]
    previous_episode_id: uuid.UUID | None
    next_episode_id: uuid.UUID | None


class ProgressIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    position_s: float = Field(ge=0)
    completed: bool = False


# ---- admin API -----------------------------------------------------------------------------------------------------------
class AdminSource(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    language_code: str
    era: str
    topic: str
    document_title: str
    source_title: str
    source_url: str
    source_type: str
    license: str | None
    status: str
    version: int
    chunk_count: int
    updated_at: datetime


class SourceIngestOut(BaseModel):
    action: str
    source: AdminSource


class RetrievalPreviewIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    language_code: str = Field(min_length=2, max_length=10)
    query: str = Field(min_length=2, max_length=300)
    era: str | None = Field(default=None, max_length=60)
    limit: int = Field(default=6, ge=1, le=20)


class PassageOut(BaseModel):
    chunk_id: str
    source_id: str
    language_code: str
    era: str
    document_title: str
    source_title: str
    source_url: str
    text: str
    score: float


class AdminEpisodeSummary(BaseModel):
    id: uuid.UUID
    language_code: str
    title: str
    era: str
    status: str
    version: int
    narration_language: str
    runtime_s: int
    validation_passed: bool | None
    issue_count: int
    created_at: datetime
    published_at: datetime | None


class AdminEpisodeDetail(AdminEpisodeSummary):
    synopsis: str
    research: dict | None
    validation: dict | None
    prompt_versions: dict | None
    scenes: list[SceneOut]
    citations: list[CitationOut]


class RunOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    language_code: str
    topic: str
    status: str
    stage: str | None
    attempts: int
    error: str | None
    usage_json: dict | None
    episode_id: uuid.UUID | None
    created_at: datetime
    finished_at: datetime | None
