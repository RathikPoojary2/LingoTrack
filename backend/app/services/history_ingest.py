"""Idempotent ingestion of curated Language History sources.

A source is identified by (language_code, source_url). Re-ingesting identical text changes nothing; changed text bumps the
version, re-chunks it and returns the source to "draft" so it must be reviewed again. Ingestion never approves a source:
approval is a separate, explicit reviewer action.
"""
import hashlib
from dataclasses import dataclass
from typing import Callable

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.history import SOURCE_APPROVED, SOURCE_DRAFT, HistoryChunk, HistorySource
from app.models.language import Language
from app.schemas.history import SourceIn
from app.services.history_text import chunk_text

Embedder = Callable[[list[str]], list[list[float]]]


class IngestError(Exception):
    pass


@dataclass(frozen=True)
class IngestResult:
    source: HistorySource
    action: str  # "created" | "updated" | "unchanged"


def _fill_chunks(db: Session, source: HistorySource, embedder: Embedder | None) -> None:
    pieces = chunk_text(source.content_text)
    vectors = embedder(pieces) if embedder and pieces else [None] * len(pieces)
    for ord_, (text, vector) in enumerate(zip(pieces, vectors)):
        db.add(HistoryChunk(source_id=source.id, language_code=source.language_code, ord=ord_, text=text, embedding=vector))


def ingest_source(db: Session, data: SourceIn, embedder: Embedder | None = None) -> IngestResult:
    language = db.get(Language, data.language_code)
    if language is None or not language.is_learning_language:
        raise IngestError(f"'{data.language_code}' is not a learning language")
    digest = hashlib.sha256(data.content_text.strip().encode("utf-8")).hexdigest()
    source = db.scalar(
        select(HistorySource).where(
            HistorySource.language_code == data.language_code, HistorySource.source_url == data.source_url
        )
    )
    if source is not None and source.content_hash == digest:
        return IngestResult(source, "unchanged")

    fields = {
        "era": data.era, "topic": data.topic, "document_title": data.document_title, "source_title": data.source_title,
        "source_type": data.source_type, "license": data.license, "content_language": data.content_language,
        "content_text": data.content_text.strip(), "content_hash": digest,
    }
    if source is None:
        source = HistorySource(language_code=data.language_code, source_url=data.source_url, status=SOURCE_DRAFT, **fields)
        db.add(source)
        db.flush()
        action = "created"
    else:
        for name, value in fields.items():
            setattr(source, name, value)
        source.version += 1
        source.status = SOURCE_DRAFT  # changed evidence needs a fresh review
        source.reviewed_by = None
        for chunk in list(source.chunks):
            db.delete(chunk)
        db.flush()
        action = "updated"
    _fill_chunks(db, source, embedder)
    db.flush()
    return IngestResult(source, action)


def approved_count(db: Session, language_code: str) -> int:
    return len(list(db.scalars(
        select(HistorySource.id).where(HistorySource.language_code == language_code, HistorySource.status == SOURCE_APPROVED)
    )))
