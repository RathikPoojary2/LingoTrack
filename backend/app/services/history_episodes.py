"""Learner reads, viewing progress and the editorial publish workflow for Language History episodes.

Language isolation: the learner functions take the language code from the server-side learning settings and put it in
every query. An episode of another language is reported as "not found", exactly like a missing one.
"""
import uuid
from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.history import (
    EPISODE_DRAFT, EPISODE_IN_REVIEW, EPISODE_PUBLISHED, EPISODE_REJECTED, EPISODE_UNPUBLISHED, SOURCE_APPROVED,
    HistoryChunk, HistoryEpisode, HistoryProgress, HistoryScene, HistorySource,
)
from app.models.language import Language
from app.models.user import User
from app.schemas.history import (
    CitationOut, ClaimOut, EpisodeDetail, EpisodeLibrary, EpisodeSummary, HistoryLanguage, ProgressIn, ProgressOut, SceneOut,
    SubtitleSegment,
)

EXCERPT_CHARS = 280
FALLBACK_NARRATION = "en"


def _not_found() -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Episode not found")


def _progress_out(row: HistoryProgress | None) -> ProgressOut | None:
    if row is None:
        return None
    return ProgressOut(position_s=row.position_s, completed=row.completed, updated_at=row.updated_at)


def _summary(episode: HistoryEpisode, progress: HistoryProgress | None) -> EpisodeSummary:
    return EpisodeSummary(
        id=episode.id, title=episode.title, synopsis=episode.synopsis, era=episode.era, runtime_s=episode.runtime_s,
        scene_count=len(episode.scenes), narration_language=episode.narration_language, cover_ref=episode.cover_ref,
        progress=_progress_out(progress),
    )


def _published_for(db: Session, language_code: str, interface_code: str) -> list[HistoryEpisode]:
    """Published episodes of this learning language, one per slug, preferring narration in the learner's interface language."""
    rows = db.scalars(
        select(HistoryEpisode)
        .where(
            HistoryEpisode.language_code == language_code,
            HistoryEpisode.status == EPISODE_PUBLISHED,
            HistoryEpisode.narration_language.in_({interface_code, FALLBACK_NARRATION}),
        )
        .order_by(HistoryEpisode.sort_order, HistoryEpisode.era, HistoryEpisode.title)
    ).all()
    best: dict[str, HistoryEpisode] = {}
    for episode in rows:
        current = best.get(episode.slug)
        if current is None or (episode.narration_language == interface_code and current.narration_language != interface_code):
            best[episode.slug] = episode
    return [e for e in rows if best.get(e.slug) is e]


def library(db: Session, user: User) -> EpisodeLibrary:
    settings = user.learning_settings
    language = settings.learning_language
    episodes = _published_for(db, language.code, settings.interface_language_code)
    progress = {
        p.episode_id: p
        for p in db.scalars(
            select(HistoryProgress).where(HistoryProgress.user_id == user.id, HistoryProgress.language_code == language.code)
        )
    }
    resume = [e for e in episodes if (p := progress.get(e.id)) and p.position_s > 0 and not p.completed]
    resume.sort(key=lambda e: progress[e.id].updated_at, reverse=True)
    return EpisodeLibrary(
        language=HistoryLanguage(code=language.code, name=language.name, native_name=language.native_name, flag=language.flag),
        episodes=[_summary(e, progress.get(e.id)) for e in episodes],
        continue_watching=resume[0].id if resume else None,
    )


def scene_out(scene: HistoryScene, start_s: float) -> SceneOut:
    return SceneOut(
        id=scene.id, ord=scene.ord, start_s=round(start_s, 2), duration_s=scene.duration_s, narration=scene.narration,
        subtitles=[SubtitleSegment(**s) for s in scene.subtitles], visual=scene.visual_plan, transition=scene.transition,
        dramatised=scene.dramatised, audio_ref=scene.audio_ref, asset_ref=scene.asset_ref,
        claims=[ClaimOut(text=c["text"], kind=c["kind"], citation_ids=list(c.get("chunk_ids", []))) for c in scene.claims],
    )


def scenes_and_citations(db: Session, episode: HistoryEpisode) -> tuple[list[SceneOut], list[CitationOut]]:
    scenes, cursor = [], 0.0
    for scene in episode.scenes:
        scenes.append(scene_out(scene, cursor))
        cursor += scene.duration_s
    chunk_ids = {uuid.UUID(cid) for scene in episode.scenes for c in scene.claims for cid in c.get("chunk_ids", [])}
    citations: list[CitationOut] = []
    if chunk_ids:
        rows = db.execute(
            select(HistoryChunk, HistorySource)
            .join(HistorySource, HistorySource.id == HistoryChunk.source_id)
            .where(HistoryChunk.id.in_(chunk_ids), HistoryChunk.language_code == episode.language_code)
        ).all()
        citations = [
            CitationOut(
                id=str(chunk.id), source_title=source.source_title, document_title=source.document_title,
                source_url=source.source_url, source_type=source.source_type, license=source.license,
                excerpt=chunk.text[:EXCERPT_CHARS],
            )
            for chunk, source in sorted(rows, key=lambda r: (r[1].source_title, r[0].ord))
        ]
    return scenes, citations


def _visible_episode(db: Session, user: User, episode_id: uuid.UUID) -> tuple[HistoryEpisode, list[HistoryEpisode]]:
    settings = user.learning_settings
    visible = _published_for(db, settings.learning_language_code, settings.interface_language_code)
    for episode in visible:
        if episode.id == episode_id:
            return episode, visible
    raise _not_found()


def detail(db: Session, user: User, episode_id: uuid.UUID) -> EpisodeDetail:
    episode, visible = _visible_episode(db, user, episode_id)
    progress = db.get(HistoryProgress, (user.id, episode.id))
    scenes, citations = scenes_and_citations(db, episode)
    position = visible.index(episode)
    return EpisodeDetail(
        **_summary(episode, progress).model_dump(), scenes=scenes, citations=citations,
        previous_episode_id=visible[position - 1].id if position > 0 else None,
        next_episode_id=visible[position + 1].id if position + 1 < len(visible) else None,
    )


def save_progress(db: Session, user: User, episode_id: uuid.UUID, body: ProgressIn) -> ProgressOut:
    episode, _ = _visible_episode(db, user, episode_id)
    if body.position_s > episode.runtime_s + 5:
        raise HTTPException(status_code=422, detail="Position is beyond the episode's end")
    row = db.get(HistoryProgress, (user.id, episode.id))
    if row is None:
        row = HistoryProgress(user_id=user.id, episode_id=episode.id, language_code=episode.language_code)
        db.add(row)
    row.position_s = 0.0 if body.completed else min(body.position_s, float(episode.runtime_s))
    row.completed = row.completed or body.completed  # finishing is sticky; re-watching never un-completes it
    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    return ProgressOut(position_s=row.position_s, completed=row.completed, updated_at=row.updated_at)


# ---- editorial workflow ----------------------------------------------------------------------------------------------------
def get_episode(db: Session, episode_id: uuid.UUID) -> HistoryEpisode:
    episode = db.get(HistoryEpisode, episode_id)
    if episode is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Episode not found")
    return episode


def _conflict(message: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=message)


def publish(db: Session, episode_id: uuid.UUID, admin: User) -> HistoryEpisode:
    episode = get_episode(db, episode_id)
    if episode.status == EPISODE_PUBLISHED:
        return episode  # idempotent
    if episode.status != EPISODE_IN_REVIEW:
        raise _conflict(f"Only an episode in review can be published (this one is '{episode.status}').")
    validation = episode.validation_json or {}
    if validation.get("passed") is not True:
        raise _conflict("This episode has no passing validation result and cannot be published.")
    if not episode.scenes:
        raise _conflict("This episode has no scenes.")
    chunk_ids = {uuid.UUID(cid) for s in episode.scenes for c in s.claims for cid in c.get("chunk_ids", [])}
    if chunk_ids:
        rows = db.execute(
            select(HistoryChunk.id, HistoryChunk.language_code, HistorySource.status)
            .join(HistorySource, HistorySource.id == HistoryChunk.source_id)
            .where(HistoryChunk.id.in_(chunk_ids))
        ).all()
        found = {r[0] for r in rows}
        if found != chunk_ids:
            raise _conflict("A cited passage no longer exists; regenerate the episode.")
        if any(r[1] != episode.language_code for r in rows):
            raise _conflict("A cited passage belongs to another learning language.")
        if any(r[2] != SOURCE_APPROVED for r in rows):
            raise _conflict("A cited source is no longer approved; re-review it or regenerate the episode.")
    for older in db.scalars(
        select(HistoryEpisode).where(
            HistoryEpisode.language_code == episode.language_code, HistoryEpisode.slug == episode.slug,
            HistoryEpisode.narration_language == episode.narration_language, HistoryEpisode.status == EPISODE_PUBLISHED,
            HistoryEpisode.id != episode.id,
        )
    ):
        older.status = EPISODE_UNPUBLISHED
    episode.status = EPISODE_PUBLISHED
    episode.approved_by = admin.id
    episode.published_at = datetime.now(timezone.utc)
    db.commit()
    return episode


def unpublish(db: Session, episode_id: uuid.UUID) -> HistoryEpisode:
    episode = get_episode(db, episode_id)
    if episode.status == EPISODE_UNPUBLISHED:
        return episode
    if episode.status != EPISODE_PUBLISHED:
        raise _conflict(f"Only a published episode can be unpublished (this one is '{episode.status}').")
    episode.status = EPISODE_UNPUBLISHED
    db.commit()
    return episode


def reject(db: Session, episode_id: uuid.UUID) -> HistoryEpisode:
    episode = get_episode(db, episode_id)
    if episode.status == EPISODE_REJECTED:
        return episode
    if episode.status not in (EPISODE_DRAFT, EPISODE_IN_REVIEW):
        raise _conflict(f"A '{episode.status}' episode cannot be rejected; unpublish it first.")
    episode.status = EPISODE_REJECTED
    db.commit()
    return episode


def language_name(db: Session, code: str) -> str | None:
    language = db.get(Language, code)
    return language.name if language else None
