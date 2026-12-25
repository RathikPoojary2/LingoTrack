"""Persistent Speaking Journal storage and background four-agent review runner.

Reuses the existing speaking validation, rate limiter, and four-agent LangGraph workflow (`speaking_agents.run_review`)
without changing agent behavior. Feedback generation runs in tracked worker threads with bounded graceful shutdown,
atomic claim protection against duplicate execution, stale-job interruption recovery, and safe user-scoped retry.
"""
import logging
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import desc, func, select, update
from sqlalchemy.engine import Engine
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.models.speaking_journal import SpeakingJournalEntry
from app.models.user import User
from app.schemas.speaking import (
    FeedbackOut,
    FeedbackRequest,
    FeedbackSummary,
    FeedbackTurn,
    JournalCreateRequest,
    SpeakingJournalEntryOut,
    SpeakingJournalListOut,
)
from app.services import speaking, speaking_agents
from app.services.speaking_feedback import (
    NO_SPEECH,
    PRONUNCIATION_NOTE,
    UNAVAILABLE,
    FeedbackLLM,
    _release,
    _reserve,
)

logger = logging.getLogger(__name__)

_RATE_LIMIT_ERROR = "Too many feedback requests right now. Try again shortly."
_UNAVAILABLE_ERROR = "Detailed feedback is currently unavailable."
_FAILED_ERROR = "Detailed review could not be generated."
_INTERRUPTED_ERROR = "Detailed review was interrupted before completion. Tap Retry review to try again."

STALE_RECOVERY_SECONDS = 180

_threads_lock = threading.Lock()
_active_threads: set[threading.Thread] = set()
_active_entry_ids: set[uuid.UUID] = set()
_shutdown_event = threading.Event()


def _utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def clear_shutdown_signal() -> None:
    _shutdown_event.clear()


def wait_for_pending_jobs(timeout: float = 5.0) -> None:
    """Test helper: wait briefly for background review threads started during a test."""
    with _threads_lock:
        threads = list(_active_threads)
    for t in threads:
        t.join(timeout=timeout)


def shutdown_journal_workers(timeout_seconds: float = 10.0) -> None:
    """Signal active background journal workers of shutdown and wait within a bounded window."""
    _shutdown_event.set()
    with _threads_lock:
        threads = list(_active_threads)
    if not threads:
        return
    deadline = time.monotonic() + max(0.0, timeout_seconds)
    for t in threads:
        remaining = max(0.0, deadline - time.monotonic())
        t.join(timeout=remaining)


def _to_out(entry: SpeakingJournalEntry) -> SpeakingJournalEntryOut:
    return SpeakingJournalEntryOut(
        id=str(entry.id),
        client_session_id=entry.client_session_id,
        language_code=entry.language_code,
        language_name=entry.language_name,
        level=entry.level,  # type: ignore[arg-type]
        scenario=entry.scenario,  # type: ignore[arg-type]
        mode=entry.mode,  # type: ignore[arg-type]
        character_id=entry.character_id,
        quest_id=entry.quest_id,
        duration_seconds=entry.duration_seconds,
        learner_turns=entry.learner_turns,
        turns=entry.turns,  # type: ignore[arg-type]
        status=entry.status,  # type: ignore[arg-type]
        agent_states=entry.agent_states,
        feedback=FeedbackOut.model_validate(entry.feedback) if entry.feedback is not None else None,
        error_message=entry.error_message,
        finished_at=entry.finished_at,
        created_at=entry.created_at,
        updated_at=entry.updated_at,
    )


def _empty_speech_feedback(duration_seconds: int) -> dict:
    return FeedbackOut(
        available=True,
        learner_turns=0,
        duration_seconds=duration_seconds,
        summary=FeedbackSummary(),
        next_activity=None,
        pronunciation=None,
        note=f"{NO_SPEECH} {PRONUNCIATION_NOTE}",
    ).model_dump()


def _unavailable_feedback(learner_turns: int, duration_seconds: int) -> dict:
    return FeedbackOut(
        available=False,
        learner_turns=learner_turns,
        duration_seconds=duration_seconds,
        summary=None,
        next_activity=None,
        pronunciation=None,
        note=f"{UNAVAILABLE} {PRONUNCIATION_NOTE}",
    ).model_dump()


def _mark_active_entry(entry_id: uuid.UUID) -> bool:
    with _threads_lock:
        if _shutdown_event.is_set() or entry_id in _active_entry_ids:
            return False
        _active_entry_ids.add(entry_id)
        return True


def _unmark_active_entry(entry_id: uuid.UUID) -> None:
    with _threads_lock:
        _active_entry_ids.discard(entry_id)


def _is_entry_running_locally(entry_id: uuid.UUID) -> bool:
    with _threads_lock:
        return entry_id in _active_entry_ids


def _recover_stale_entry_if_interrupted(
    db: Session,
    entry: SpeakingJournalEntry,
    *,
    stale_seconds: int = STALE_RECOVERY_SECONDS,
) -> bool:
    """Safely convert orphaned pending/processing entries (from server restarts) to `failed` so retry works."""
    if entry.status not in ("pending", "processing"):
        return False
    if _is_entry_running_locally(entry.id):
        return False
    now = datetime.now(timezone.utc)
    if (now - _utc(entry.updated_at)).total_seconds() < stale_seconds:
        return False

    res = db.execute(
        update(SpeakingJournalEntry)
        .where(
            SpeakingJournalEntry.id == entry.id,
            SpeakingJournalEntry.status.in_(("pending", "processing")),
        )
        .values(
            status="failed",
            error_message=_INTERRUPTED_ERROR,
            feedback=entry.feedback or _unavailable_feedback(entry.learner_turns, entry.duration_seconds),
            updated_at=now,
        )
    )
    if res.rowcount == 1:
        db.commit()
        db.refresh(entry)
        return True
    db.rollback()
    return False


def _run_review_task(
    entry_id: uuid.UUID,
    user_id: uuid.UUID,
    ctx: speaking_agents.ReviewContext,
    reservation: float | None,
    bind: Engine,
    *,
    already_marked_active: bool = False,
) -> None:
    model_ok = False
    planned = [a for a in speaking_agents.AGENT_ORDER if a != "quest" or ctx.quest is not None]
    agent_states: dict = {
        "planned": planned,
        "state": {a: "working" for a in planned},
        "parts": {},
        "next_activity": None,
    }
    try:
        with Session(bind=bind, autoflush=False, expire_on_commit=False) as db:
            entry = db.get(SpeakingJournalEntry, entry_id)
            if entry is None or entry.status == "completed":
                return
            entry.status = "processing"
            entry.error_message = None
            entry.agent_states = dict(agent_states)
            entry.updated_at = datetime.now(timezone.utc)
            db.commit()

            for event_name, payload in speaking_agents.run_review(ctx):
                if _shutdown_event.is_set():
                    entry.status = "failed"
                    entry.error_message = _INTERRUPTED_ERROR
                    if entry.feedback is None:
                        entry.feedback = _unavailable_feedback(len(ctx.learner_turns), ctx.req.duration_seconds)
                    entry.updated_at = datetime.now(timezone.utc)
                    db.commit()
                    return
                if event_name == "start":
                    started = payload.get("agents") or planned
                    agent_states["planned"] = list(started)
                    agent_states["state"] = {a: "working" for a in started}
                    entry.agent_states = {
                        "planned": list(agent_states["planned"]),
                        "state": dict(agent_states["state"]),
                        "parts": dict(agent_states["parts"]),
                        "next_activity": agent_states["next_activity"],
                    }
                    entry.updated_at = datetime.now(timezone.utc)
                    db.commit()
                elif event_name == "agent":
                    agent = payload.get("agent")
                    status_val = payload.get("status")
                    if agent:
                        agent_states["state"][agent] = status_val
                    if status_val == "done" and agent in ("analyst", "quest"):
                        model_ok = True
                    data = payload.get("data")
                    if isinstance(data, dict):
                        if agent == "coach":
                            agent_states["next_activity"] = data.get("next_activity")
                        else:
                            agent_states["parts"].update(data)
                    entry.agent_states = {
                        "planned": list(agent_states["planned"]),
                        "state": dict(agent_states["state"]),
                        "parts": dict(agent_states["parts"]),
                        "next_activity": agent_states["next_activity"],
                    }
                    entry.updated_at = datetime.now(timezone.utc)
                    db.commit()
                elif event_name == "complete":
                    entry.feedback = payload
                    if payload.get("available"):
                        entry.status = "completed"
                        entry.error_message = None
                    else:
                        entry.status = "failed"
                        entry.error_message = _FAILED_ERROR
                    entry.updated_at = datetime.now(timezone.utc)
                    db.commit()
    except Exception as exc:  # noqa: BLE001
        logger.error("speaking journal background review failed (%s)", type(exc).__name__)
        try:
            with Session(bind=bind, autoflush=False, expire_on_commit=False) as db:
                entry = db.get(SpeakingJournalEntry, entry_id)
                if entry is not None:
                    entry.status = "failed"
                    entry.error_message = _FAILED_ERROR
                    if entry.feedback is None:
                        entry.feedback = _unavailable_feedback(len(ctx.learner_turns), ctx.req.duration_seconds)
                    entry.updated_at = datetime.now(timezone.utc)
                    db.commit()
        except Exception as inner:  # noqa: BLE001
            logger.error("failed to persist speaking journal failure state (%s)", type(inner).__name__)
    finally:
        if already_marked_active:
            _unmark_active_entry(entry_id)
        if reservation is not None and not model_ok:
            _release(user_id, reservation)


def _launch_worker(
    entry_id: uuid.UUID,
    user_id: uuid.UUID,
    ctx: speaking_agents.ReviewContext,
    reservation: float | None,
    bind: Engine,
    *,
    run_async: bool,
) -> None:
    if not run_async:
        try:
            _run_review_task(entry_id, user_id, ctx, reservation, bind, already_marked_active=True)
        except BaseException:
            _unmark_active_entry(entry_id)
            raise
        return

    def _worker() -> None:
        try:
            _run_review_task(entry_id, user_id, ctx, reservation, bind, already_marked_active=True)
        finally:
            with _threads_lock:
                _active_threads.discard(thread)

    thread = threading.Thread(target=_worker, name=f"speaking-journal-{entry_id}", daemon=True)
    with _threads_lock:
        _active_threads.add(thread)
    try:
        thread.start()
    except BaseException:
        with _threads_lock:
            _active_threads.discard(thread)
        _unmark_active_entry(entry_id)
        raise


def create_entry(
    db: Session,
    user: User,
    body: JournalCreateRequest,
    llm: FeedbackLLM | None,
    *,
    run_async: bool = True,
) -> SpeakingJournalEntryOut:
    lang = speaking.resolve_language(db, user, body.language)
    speaking.resolve_character_and_quest(body.character, body.quest)

    existing = db.scalar(
        select(SpeakingJournalEntry).where(
            SpeakingJournalEntry.user_id == user.id,
            SpeakingJournalEntry.client_session_id == body.client_session_id,
        )
    )
    if existing is not None:
        return _to_out(existing)

    learner_turns = sum(1 for turn in body.turns if turn.speaker == "learner" and turn.text.strip())
    mode = "quest" if body.quest else "free"
    finished_at = body.finished_at or datetime.now(timezone.utc)
    if finished_at.tzinfo is None:
        finished_at = finished_at.replace(tzinfo=timezone.utc)

    entry = SpeakingJournalEntry(
        user_id=user.id,
        client_session_id=body.client_session_id,
        language_code=lang.code,
        language_name=lang.name,
        level=body.level,
        scenario=body.scenario,
        mode=mode,
        character_id=body.character,
        quest_id=body.quest,
        duration_seconds=body.duration_seconds,
        learner_turns=learner_turns,
        turns=[turn.model_dump() for turn in body.turns],
        status="pending",
        finished_at=finished_at,
    )

    if learner_turns == 0:
        entry.status = "completed"
        entry.agent_states = {"planned": [], "state": {}, "parts": {}, "next_activity": None}
        entry.feedback = _empty_speech_feedback(body.duration_seconds)
    elif llm is None:
        entry.status = "failed"
        entry.error_message = _UNAVAILABLE_ERROR
        entry.agent_states = {"planned": [], "state": {}, "parts": {}, "next_activity": None}
        entry.feedback = _unavailable_feedback(learner_turns, body.duration_seconds)

    db.add(entry)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.scalar(
            select(SpeakingJournalEntry).where(
                SpeakingJournalEntry.user_id == user.id,
                SpeakingJournalEntry.client_session_id == body.client_session_id,
            )
        )
        if existing is not None:
            return _to_out(existing)
        raise
    db.refresh(entry)

    if learner_turns == 0 or llm is None:
        return _to_out(entry)

    if _shutdown_event.is_set():
        entry.status = "failed"
        entry.error_message = _INTERRUPTED_ERROR
        entry.feedback = _unavailable_feedback(learner_turns, body.duration_seconds)
        db.commit()
        db.refresh(entry)
        return _to_out(entry)

    try:
        reservation = _reserve(user.id)
    except HTTPException:
        entry.status = "failed"
        entry.error_message = _RATE_LIMIT_ERROR
        entry.feedback = _unavailable_feedback(learner_turns, body.duration_seconds)
        db.commit()
        db.refresh(entry)
        return _to_out(entry)

    if not _mark_active_entry(entry.id):
        _release(user.id, reservation)
        return _to_out(entry)

    claimed = db.execute(
        update(SpeakingJournalEntry)
        .where(SpeakingJournalEntry.id == entry.id, SpeakingJournalEntry.status == "pending")
        .values(status="processing", updated_at=datetime.now(timezone.utc))
    )
    if claimed.rowcount != 1:
        db.rollback()
        _unmark_active_entry(entry.id)
        _release(user.id, reservation)
        refreshed = db.get(SpeakingJournalEntry, entry.id)
        return _to_out(refreshed or entry)
    db.commit()
    db.refresh(entry)
    initial_out = _to_out(entry)

    req = FeedbackRequest(
        language=lang.code,
        level=body.level,
        scenario=body.scenario,
        duration_seconds=body.duration_seconds,
        turns=body.turns,
        character=body.character,
        quest=body.quest,
        client_session_id=body.client_session_id,
    )
    settings = user.learning_settings
    ctx = speaking_agents.build_context(req, lang.name, settings.interface_language.name, settings.level, llm)
    bind = db.get_bind()
    if not isinstance(bind, Engine):
        bind = bind.engine  # type: ignore[union-attr]

    effective_async = run_async and not isinstance(bind.pool, StaticPool)
    if not effective_async:
        db.commit()

    _launch_worker(entry.id, user.id, ctx, reservation, bind, run_async=effective_async)
    if not effective_async:
        db.expire_all()
        refreshed = db.get(SpeakingJournalEntry, entry.id)
        return _to_out(refreshed or entry)
    return initial_out


def retry_entry(
    db: Session,
    user: User,
    entry_id: uuid.UUID,
    llm: FeedbackLLM | None,
    *,
    run_async: bool = True,
) -> SpeakingJournalEntryOut:
    entry = db.scalar(
        select(SpeakingJournalEntry).where(
            SpeakingJournalEntry.id == entry_id,
            SpeakingJournalEntry.user_id == user.id,
        )
    )
    if entry is None:
        raise HTTPException(404, "Speaking journal entry not found")

    _recover_stale_entry_if_interrupted(db, entry)

    if entry.status == "completed" or entry.learner_turns == 0:
        return _to_out(entry)
    if _is_entry_running_locally(entry.id):
        return _to_out(entry)

    if llm is None:
        entry.status = "failed"
        entry.error_message = _UNAVAILABLE_ERROR
        entry.feedback = entry.feedback or _unavailable_feedback(entry.learner_turns, entry.duration_seconds)
        entry.updated_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(entry)
        return _to_out(entry)

    if _shutdown_event.is_set():
        return _to_out(entry)

    lang = speaking.resolve_language(db, user, entry.language_code)
    speaking.resolve_character_and_quest(entry.character_id, entry.quest_id)
    turns = [FeedbackTurn.model_validate(t) for t in entry.turns]

    reservation = _reserve(user.id)
    if not _mark_active_entry(entry.id):
        _release(user.id, reservation)
        db.refresh(entry)
        return _to_out(entry)

    now = datetime.now(timezone.utc)
    claimed = db.execute(
        update(SpeakingJournalEntry)
        .where(
            SpeakingJournalEntry.id == entry.id,
            SpeakingJournalEntry.user_id == user.id,
            SpeakingJournalEntry.status.in_(("failed", "pending")),
        )
        .values(status="processing", error_message=None, feedback=None, updated_at=now)
    )
    if claimed.rowcount != 1:
        db.rollback()
        _unmark_active_entry(entry.id)
        _release(user.id, reservation)
        db.refresh(entry)
        return _to_out(entry)
    db.commit()
    db.refresh(entry)
    initial_out = _to_out(entry)

    req = FeedbackRequest(
        language=lang.code,
        level=entry.level,  # type: ignore[arg-type]
        scenario=entry.scenario,  # type: ignore[arg-type]
        duration_seconds=entry.duration_seconds,
        turns=turns,
        character=entry.character_id,
        quest=entry.quest_id,
        client_session_id=entry.client_session_id,
    )
    settings = user.learning_settings
    ctx = speaking_agents.build_context(req, lang.name, settings.interface_language.name, settings.level, llm)
    bind = db.get_bind()
    if not isinstance(bind, Engine):
        bind = bind.engine  # type: ignore[union-attr]

    effective_async = run_async and not isinstance(bind.pool, StaticPool)
    if not effective_async:
        db.commit()

    _launch_worker(entry.id, user.id, ctx, reservation, bind, run_async=effective_async)
    if not effective_async:
        db.expire_all()
        refreshed = db.get(SpeakingJournalEntry, entry.id)
        return _to_out(refreshed or entry)
    return initial_out


def list_entries(db: Session, user: User, *, limit: int = 20, offset: int = 0) -> SpeakingJournalListOut:
    total = int(
        db.scalar(
            select(func.count()).select_from(SpeakingJournalEntry).where(SpeakingJournalEntry.user_id == user.id)
        )
        or 0
    )
    rows = db.scalars(
        select(SpeakingJournalEntry)
        .where(SpeakingJournalEntry.user_id == user.id)
        .order_by(desc(SpeakingJournalEntry.finished_at), desc(SpeakingJournalEntry.created_at))
        .limit(limit)
        .offset(offset)
    ).all()
    for row in rows:
        _recover_stale_entry_if_interrupted(db, row)
    return SpeakingJournalListOut(items=[_to_out(r) for r in rows], total=total)


def get_entry(db: Session, user: User, entry_id: uuid.UUID) -> SpeakingJournalEntryOut:
    entry = db.scalar(
        select(SpeakingJournalEntry).where(
            SpeakingJournalEntry.id == entry_id,
            SpeakingJournalEntry.user_id == user.id,
        )
    )
    if entry is None:
        raise HTTPException(404, "Speaking journal entry not found")
    _recover_stale_entry_if_interrupted(db, entry)
    return _to_out(entry)
