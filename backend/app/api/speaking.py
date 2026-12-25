import uuid

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.api.deps import get_onboarded_user
from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.models.user import User
from app.schemas.speaking import (
    AdventureOut,
    FeedbackOut,
    FeedbackRequest,
    JournalCreateRequest,
    ScenarioList,
    SpeakingJournalEntryOut,
    SpeakingJournalListOut,
    SpeakingOptions,
    SpeakingSessionOut,
    SpeakingSessionRequest,
)
from app.services import speaking, speaking_agents, speaking_feedback, speaking_journal
from app.services.speaking_feedback import FeedbackLLM, get_feedback_llm
from app.services.speaking_provider import SpeakingProvider, get_speaking_provider

# Optional Gemini Live feature. Without a configured key these routes answer 503 / available=false and every other
# feature is unaffected. The permanent API key never leaves the server: the browser gets a one-use ephemeral token.
# Every route needs the signed-in, onboarded learner, and nothing here reads or writes another learner's data.
router = APIRouter(prefix="/speaking", tags=["speaking"])


@router.get("/scenarios", response_model=ScenarioList, summary="Speaking scenarios and whether speaking practice is available")
def list_scenarios(user: User = Depends(get_onboarded_user), provider: SpeakingProvider | None = Depends(get_speaking_provider)):
    return speaking.list_scenarios(available=provider is not None)


@router.get("/options", response_model=SpeakingOptions, summary="Languages (from the catalogue), scenarios and levels for the speaking setup screen")
def speaking_options(
    user: User = Depends(get_onboarded_user), db: Session = Depends(get_db), provider: SpeakingProvider | None = Depends(get_speaking_provider),
):
    return speaking.options(db, user, available=provider is not None)


@router.get("/adventure", response_model=AdventureOut, summary="The Adventure Map: locations, guided quests and AI characters")
def adventure_map(user: User = Depends(get_onboarded_user)):
    return speaking.adventure(user)


@router.post("/session", response_model=SpeakingSessionOut, summary="Start a speaking session: returns a one-use Gemini Live token")
def start_session(
    body: SpeakingSessionRequest,
    user: User = Depends(get_onboarded_user),
    db: Session = Depends(get_db),
    provider: SpeakingProvider | None = Depends(get_speaking_provider),
    settings: Settings = Depends(get_settings),
):
    return speaking.create_session(
        db, user, body.scenario, provider, settings.gemini_live_model, language=body.language, level=body.level,
        character_id=body.character, quest_id=body.quest,
    )


@router.post("/feedback", response_model=FeedbackOut, summary="Summary of a finished speaking session (phrases, corrections, next practice)")
def session_feedback(
    body: FeedbackRequest,
    user: User = Depends(get_onboarded_user),
    db: Session = Depends(get_db),
    llm: FeedbackLLM | None = Depends(get_feedback_llm),
):
    lang = speaking.resolve_language(db, user, body.language)
    speaking.resolve_character_and_quest(body.character, body.quest)  # unknown ids are a 404, before the model is asked anything
    return speaking_feedback.review(user, body, lang.name, llm, user.learning_settings.interface_language.name)


@router.post("/review", summary="Review of a finished speaking session, run by a team of agents and streamed as each one finishes")
def session_review(
    body: FeedbackRequest,
    user: User = Depends(get_onboarded_user),
    db: Session = Depends(get_db),
    llm: FeedbackLLM | None = Depends(get_feedback_llm),
):
    lang = speaking.resolve_language(db, user, body.language)  # 404 / 422 before anything is streamed or any allowance is used
    speaking.resolve_character_and_quest(body.character, body.quest)
    settings = user.learning_settings
    ctx = speaking_agents.build_context(body, lang.name, settings.interface_language.name, settings.level, llm)  # plain values: the streaming thread never touches the database
    stream = speaking_agents.start_review(user.id, ctx)  # a 429 is raised here, as a normal error, before the stream starts
    return StreamingResponse(stream, media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.post("/journal", response_model=SpeakingJournalEntryOut, summary="Persist a finished speaking session and start the background review")
def create_journal_entry(
    body: JournalCreateRequest,
    user: User = Depends(get_onboarded_user),
    db: Session = Depends(get_db),
    llm: FeedbackLLM | None = Depends(get_feedback_llm),
):
    return speaking_journal.create_entry(db, user, body, llm)


@router.get("/journal", response_model=SpeakingJournalListOut, summary="List the current learner's saved speaking journal entries")
def list_journal_entries(
    limit: int = Query(20, ge=1, le=50),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_onboarded_user),
    db: Session = Depends(get_db),
):
    return speaking_journal.list_entries(db, user, limit=limit, offset=offset)


@router.get("/journal/{entry_id}", response_model=SpeakingJournalEntryOut, summary="Fetch a single speaking journal entry owned by the learner")
def read_journal_entry(
    entry_id: uuid.UUID,
    user: User = Depends(get_onboarded_user),
    db: Session = Depends(get_db),
):
    return speaking_journal.get_entry(db, user, entry_id)


@router.post("/journal/{entry_id}/retry", response_model=SpeakingJournalEntryOut, summary="Retry interrupted or failed feedback generation for a speaking journal entry")
def retry_journal_entry(
    entry_id: uuid.UUID,
    user: User = Depends(get_onboarded_user),
    db: Session = Depends(get_db),
    llm: FeedbackLLM | None = Depends(get_feedback_llm),
):
    return speaking_journal.retry_entry(db, user, entry_id, llm)
