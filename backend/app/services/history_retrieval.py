"""Language-filtered retrieval over approved Language History sources.

The language filter is part of the query, not a post-filter: chunks of other languages are never loaded. Only chunks of
sources whose review status is "approved" are searchable. Ranking is keyword overlap, combined with cosine similarity when
both the query and the chunk have embeddings (pgvector `<=>` in SQL on PostgreSQL, in Python elsewhere).
"""
import math
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.history import SOURCE_APPROVED, HistoryChunk, HistorySource
from app.services.history_text import tokens

DEFAULT_LIMIT = 8
KEYWORD_CANDIDATE_CAP = 400  # chunks scored in Python per request; the corpus is curated, so this is generous


@dataclass(frozen=True)
class Passage:
    chunk_id: str
    source_id: str
    language_code: str
    text: str
    era: str
    topic: str
    document_title: str
    source_title: str
    source_url: str
    source_type: str
    license: str | None
    score: float


def _cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    norm = math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b))
    return dot / norm if norm else 0.0


def _base_query(language_code: str, era: str | None):
    stmt = (
        select(HistoryChunk, HistorySource)
        .join(HistorySource, HistorySource.id == HistoryChunk.source_id)
        .where(HistoryChunk.language_code == language_code)
        .where(HistorySource.language_code == language_code)  # belt and braces: both rows must agree
        .where(HistorySource.status == SOURCE_APPROVED)
    )
    if era:
        stmt = stmt.where(HistorySource.era == era)
    return stmt


def retrieve(
    db: Session,
    language_code: str,
    query: str,
    *,
    era: str | None = None,
    limit: int = DEFAULT_LIMIT,
    query_embedding: list[float] | None = None,
) -> list[Passage]:
    stmt = _base_query(language_code, era)
    use_sql_vector = query_embedding is not None and db.get_bind().dialect.name == "postgresql"
    rows = []
    if use_sql_vector:
        vector_stmt = stmt.where(HistoryChunk.embedding.is_not(None)).order_by(
            HistoryChunk.embedding.cosine_distance(query_embedding)
        )
        rows = db.execute(vector_stmt.limit(limit)).all()
        if not rows:
            # No chunk of this language has an embedding (sources ingested without a model key): keyword search still works.
            use_sql_vector = False
    if not use_sql_vector:
        rows = db.execute(stmt.limit(KEYWORD_CANDIDATE_CAP)).all()

    query_terms = set(tokens(query))
    scored: list[tuple[float, HistoryChunk, HistorySource]] = []
    for position, (chunk, source) in enumerate(rows):
        chunk_terms = set(tokens(chunk.text)) | set(tokens(source.topic)) | set(tokens(source.document_title))
        keyword = len(query_terms & chunk_terms) / len(query_terms) if query_terms else 0.0
        if use_sql_vector:
            score = 1.0 - position / (len(rows) + 1) + keyword
        elif query_embedding is not None and chunk.embedding:
            score = keyword + _cosine(query_embedding, list(chunk.embedding))
        else:
            score = keyword
        if score > 0 or not query_terms:
            scored.append((score, chunk, source))
    scored.sort(key=lambda item: (-item[0], item[1].source_id.hex, item[1].ord))
    return [
        Passage(
            chunk_id=str(chunk.id), source_id=str(source.id), language_code=chunk.language_code, text=chunk.text,
            era=source.era, topic=source.topic, document_title=source.document_title, source_title=source.source_title,
            source_url=source.source_url, source_type=source.source_type, license=source.license, score=round(score, 4),
        )
        for score, chunk, source in scored[:limit]
    ]
