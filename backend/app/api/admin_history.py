import json
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.db.session import get_db
from app.models.history import HistoryChunk, HistoryEpisode, HistoryGenerationRun, HistorySource
from app.models.language import Language
from app.models.user import User
from app.schemas.history import (
    AdminEpisodeDetail, AdminEpisodeSummary, AdminSource, PassageOut, RetrievalPreviewIn, RunOut, SourceIn,
    SourceIngestOut, SourceReview,
)
from app.services import history_episodes, history_ingest, history_retrieval

router = APIRouter(prefix="/admin/history", tags=["admin"], dependencies=[Depends(require_admin)])


def _source_out(db: Session, source: HistorySource) -> AdminSource:
    count = db.scalar(select(func.count()).select_from(HistoryChunk).where(HistoryChunk.source_id == source.id)) or 0
    return AdminSource(
        id=source.id, language_code=source.language_code, era=source.era, topic=source.topic,
        document_title=source.document_title, source_title=source.source_title, source_url=source.source_url,
        source_type=source.source_type, license=source.license, status=source.status, version=source.version,
        chunk_count=count, updated_at=source.updated_at,
    )


def _episode_summary(episode: HistoryEpisode) -> AdminEpisodeSummary:
    validation = episode.validation_json or {}
    return AdminEpisodeSummary(
        id=episode.id, language_code=episode.language_code, title=episode.title, era=episode.era, status=episode.status,
        version=episode.version, narration_language=episode.narration_language, runtime_s=episode.runtime_s,
        validation_passed=validation.get("passed"), issue_count=len(validation.get("issues", [])),
        created_at=episode.created_at, published_at=episode.published_at,
    )


@router.get("/sources", response_model=list[AdminSource], summary="Ingested sources, optionally for one language")
def list_sources(language_code: str | None = None, db: Session = Depends(get_db)):
    stmt = select(HistorySource).order_by(HistorySource.language_code, HistorySource.era, HistorySource.document_title)
    if language_code:
        stmt = stmt.where(HistorySource.language_code == language_code)
    return [_source_out(db, s) for s in db.scalars(stmt)]


@router.post("/sources", response_model=SourceIngestOut, status_code=status.HTTP_201_CREATED, summary="Ingest a source (draft)")
def ingest_source(body: SourceIn, db: Session = Depends(get_db)):
    try:
        result = history_ingest.ingest_source(db, body)
    except history_ingest.IngestError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from None
    db.commit()
    return SourceIngestOut(action=result.action, source=_source_out(db, result.source))


@router.post("/sources/{source_id}/review", response_model=AdminSource, summary="Approve, reject or return a source to draft")
def review_source(source_id: uuid.UUID, body: SourceReview, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    source = db.get(HistorySource, source_id)
    if source is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source not found")
    source.status = body.status
    source.reviewed_by = admin.id
    db.commit()
    return _source_out(db, source)


@router.post("/retrieval-preview", response_model=list[PassageOut], summary="What retrieval returns for a query and language")
def retrieval_preview(body: RetrievalPreviewIn, db: Session = Depends(get_db)):
    if db.get(Language, body.language_code) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown language")
    passages = history_retrieval.retrieve(db, body.language_code, body.query, era=body.era, limit=body.limit)
    return [PassageOut(**{k: getattr(p, k) for k in PassageOut.model_fields}) for p in passages]


@router.get("/episodes", response_model=list[AdminEpisodeSummary], summary="All episodes in every status")
def list_episodes(language_code: str | None = None, status_filter: str | None = None, db: Session = Depends(get_db)):
    stmt = select(HistoryEpisode).order_by(HistoryEpisode.language_code, HistoryEpisode.created_at.desc())
    if language_code:
        stmt = stmt.where(HistoryEpisode.language_code == language_code)
    if status_filter:
        stmt = stmt.where(HistoryEpisode.status == status_filter)
    return [_episode_summary(e) for e in db.scalars(stmt)]


@router.get("/episodes/{episode_id}", response_model=AdminEpisodeDetail, summary="Full episode: script, citations, validation")
def get_episode(episode_id: uuid.UUID, db: Session = Depends(get_db)):
    episode = history_episodes.get_episode(db, episode_id)
    scenes, citations = history_episodes.scenes_and_citations(db, episode)
    return AdminEpisodeDetail(
        **_episode_summary(episode).model_dump(), synopsis=episode.synopsis, research=episode.research_json,
        validation=json.loads(json.dumps(episode.validation_json)) if episode.validation_json else None,
        prompt_versions=episode.prompt_versions, scenes=scenes, citations=citations,
    )


@router.post("/episodes/{episode_id}/publish", response_model=AdminEpisodeSummary, summary="Publish an episode that passed validation")
def publish_episode(episode_id: uuid.UUID, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return _episode_summary(history_episodes.publish(db, episode_id, admin))


@router.post("/episodes/{episode_id}/unpublish", response_model=AdminEpisodeSummary, summary="Withdraw a published episode")
def unpublish_episode(episode_id: uuid.UUID, db: Session = Depends(get_db)):
    return _episode_summary(history_episodes.unpublish(db, episode_id))


@router.post("/episodes/{episode_id}/reject", response_model=AdminEpisodeSummary, summary="Reject a draft or in-review episode")
def reject_episode(episode_id: uuid.UUID, db: Session = Depends(get_db)):
    return _episode_summary(history_episodes.reject(db, episode_id))


@router.get("/runs", response_model=list[RunOut], summary="Generation runs, newest first, including failures")
def list_runs(limit: int = 50, db: Session = Depends(get_db)):
    stmt = select(HistoryGenerationRun).order_by(HistoryGenerationRun.created_at.desc()).limit(min(max(limit, 1), 200))
    return list(db.scalars(stmt))
