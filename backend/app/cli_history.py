"""Operator commands for Language History. Run from backend/:

    python -m app.cli_history ingest   --file sources.json            # dry run: validates the file, writes nothing
    python -m app.cli_history ingest   --file sources.json --apply    # stores sources as DRAFT (chunks + embeddings)
    python -m app.cli_history approve  --language de --apply          # approves every draft source of that language
    python -m app.cli_history generate --language de --topic "Luther's Bible and the shaping of standard German"
    python -m app.cli_history generate --language de --topic "..." --apply   # runs the Gemini agents and stores a draft

`sources.json` is a JSON array of objects with the fields of SourceIn (language_code, era, topic, document_title,
source_title, source_url, source_type, license, content_language, content_text). These commands change the database named
by DATABASE_URL, so run them only against a database you intend to change. Nothing here deletes data, and nothing here
publishes: an episode goes live only through the admin publish action after editorial review.
"""
import argparse
import json
import sys
from pathlib import Path

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.session import get_sessionmaker
from app.models.history import SOURCE_APPROVED, SOURCE_DRAFT, HistorySource
from app.schemas.history import SourceIn
from app.services import history_agents, history_ingest, history_retrieval
from app.services.history_llm import HistoryLLMUnavailable, build_embedder, build_llm


class CliError(Exception):
    pass


def load_sources(path: Path) -> list[SourceIn]:
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise CliError(f"cannot read {path}: {exc}") from None
    if not isinstance(raw, list) or not raw:
        raise CliError("the file must hold a non-empty JSON array of sources")
    try:
        return [SourceIn.model_validate(item) for item in raw]
    except ValidationError as exc:
        raise CliError(f"invalid source entry: {exc}") from None


def run_ingest(db: Session, sources: list[SourceIn], apply: bool, embedder=None) -> list[str]:
    lines = []
    for source in sources:
        if not apply:
            lines.append(f"would ingest [{source.language_code}] {source.document_title} ({source.source_url})")
            continue
        result = history_ingest.ingest_source(db, source, embedder.embed_documents if embedder else None)
        lines.append(f"{result.action}: [{source.language_code}] {source.document_title} -> {result.source.status}")
    if apply:
        db.commit()
    return lines


def run_approve(db: Session, language_code: str, apply: bool) -> list[str]:
    drafts = list(db.scalars(
        select(HistorySource).where(HistorySource.language_code == language_code, HistorySource.status == SOURCE_DRAFT)
    ))
    lines = [f"{'approving' if apply else 'would approve'}: {s.document_title} ({s.source_url})" for s in drafts]
    if apply:
        for source in drafts:
            source.status = SOURCE_APPROVED
        db.commit()
    return lines or ["no draft sources for that language"]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="app.cli_history", description=__doc__.split("\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)
    ingest = sub.add_parser("ingest")
    ingest.add_argument("--file", required=True, type=Path)
    ingest.add_argument("--apply", action="store_true")
    approve = sub.add_parser("approve")
    approve.add_argument("--language", required=True)
    approve.add_argument("--apply", action="store_true")
    generate = sub.add_parser("generate")
    generate.add_argument("--language", required=True)
    generate.add_argument("--topic", required=True)
    generate.add_argument("--era")
    generate.add_argument("--narration", default="en")
    generate.add_argument("--apply", action="store_true")
    args = parser.parse_args(argv)

    try:
        settings = get_settings()
        if args.command == "ingest":
            sources = load_sources(args.file)
            if not args.apply:
                for line in run_ingest(None, sources, False):  # type: ignore[arg-type]  # dry run touches no database
                    print(line)
                print("dry run: nothing written (add --apply)")
                return 0
            with get_sessionmaker()() as db:
                for line in run_ingest(db, sources, True, build_embedder(settings)):
                    print(line)
            return 0
        with get_sessionmaker()() as db:
            if args.command == "approve":
                for line in run_approve(db, args.language, args.apply):
                    print(line)
                if not args.apply:
                    print("dry run: nothing written (add --apply)")
                return 0
            embedder = build_embedder(settings)
            query_embedding = embedder.embed_query(f"{args.topic} {args.era or ''}") if embedder and args.apply else None
            if not args.apply:
                found = history_retrieval.retrieve(db, args.language, f"{args.topic} {args.era or ''}", era=args.era)
                for p in found:
                    print(f"[{p.score}] {p.document_title}: {p.text[:100]}...")
                print(f"dry run: {len(found)} approved passage(s) retrieved; no model was called (add --apply)")
                return 0
            episode, run = history_agents.generate_episode(
                db, build_llm(settings), args.language, args.topic, era=args.era, narration_language=args.narration,
                query_embedding=query_embedding,
            )
            print(f"run {run.id}: {run.status} at stage '{run.stage}' after {run.attempts} attempt(s); {run.error or 'ok'}")
            if episode:
                print(f"episode {episode.id}: status={episode.status}, scenes={len(episode.scenes)}")
            return 0 if run.status == "succeeded" else 1
    except (CliError, HistoryLLMUnavailable, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
