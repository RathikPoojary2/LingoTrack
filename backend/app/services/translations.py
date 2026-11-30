"""Interface-text translation with a database cache, English fallback and rate limiting (mvp §7, §23).

Flow: validate -> rate limit -> cache lookup -> ONE provider call for the missing strings -> validate the output ->
insert-if-absent into translation_cache -> answer. Anything that goes wrong with the provider (not configured, down,
slow, malformed or unsafe output) turns into English fallback for the affected keys; it never becomes an error and
never blocks core features.

Rate limit and provider back-off are held in this process only (per instance). That is fine for one instance and a
documented limit for several; a shared limiter is a later hardening.
"""
import logging
import math
import threading
import time
import uuid
from collections import deque

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.language import Language
from app.models.translation import TranslationCache
from app.models.user import User
from app.schemas.translations import TranslationsOut
from app.services.translation_provider import SOURCE_LANGUAGE, TranslationProvider
from app.services import ui_strings
from app.services.ui_strings import UiString

logger = logging.getLogger(__name__)

RATE_LIMIT_REQUESTS = 10  # per user ...
RATE_LIMIT_WINDOW = 60.0  # ... per this many seconds
PROVIDER_BACKOFF = 60.0   # seconds without provider calls after a failure
MAX_EXPANSION = 4         # a translation longer than 4x the source (+50 characters) is not plausible UI text

_clock = time.monotonic  # replaced in tests
_lock = threading.Lock()
_requests: dict[uuid.UUID, deque] = {}
_backoff_until = 0.0


def reset_state() -> None:
    """Clear the in-process limiter and back-off (tests)."""
    global _backoff_until
    with _lock:
        _requests.clear()
        _backoff_until = 0.0


def _check_rate_limit(user_id: uuid.UUID) -> None:
    now = _clock()
    with _lock:
        window = _requests.setdefault(user_id, deque())
        while window and now - window[0] >= RATE_LIMIT_WINDOW:
            window.popleft()
        if len(window) >= RATE_LIMIT_REQUESTS:
            retry = max(1, math.ceil(RATE_LIMIT_WINDOW - (now - window[0])))
            raise HTTPException(429, "Too many translation requests", headers={"Retry-After": str(retry)})
        window.append(now)


def _provider_blocked() -> bool:
    with _lock:
        return _clock() < _backoff_until


def _start_backoff() -> None:
    global _backoff_until
    with _lock:
        _backoff_until = _clock() + PROVIDER_BACKOFF


def acceptable(source: UiString, translated: str) -> bool:
    """Reject empty, implausibly long, multi-line-injected or placeholder-altering provider output."""
    text = translated.strip()
    if not text or len(text) > MAX_EXPANSION * len(source.text) + 50:
        return False
    if "\n" in text or "\r" in text or any(ord(ch) < 32 for ch in text):
        return False
    return sorted(ui_strings.PLACEHOLDER.findall(text)) == source.placeholders


def _insert_if_absent(db: Session, rows: list[dict]) -> None:
    dialect = db.get_bind().dialect.name
    if dialect == "postgresql":
        from sqlalchemy.dialects.postgresql import insert
    elif dialect == "sqlite":
        from sqlalchemy.dialects.sqlite import insert
    else:  # pragma: no cover
        raise RuntimeError(f"unsupported dialect {dialect}")
    db.execute(insert(TranslationCache).values(rows).on_conflict_do_nothing(index_elements=["language_code", "source_hash"]))
    db.commit()


def get_translations(
    db: Session, user: User, language: str, keys: list[str] | None, provider: TranslationProvider | None
) -> TranslationsOut:
    catalog = ui_strings.CATALOG
    wanted = list(keys) if keys is not None else list(catalog)
    unknown = [k for k in wanted if k not in catalog]
    if unknown:
        raise HTTPException(422, f"Unknown translation keys: {', '.join(sorted(set(unknown))[:10])}")
    _check_rate_limit(user.id)

    interface = db.scalar(select(Language.code).where(Language.code == language, Language.is_active, Language.is_interface_language))
    if interface is None:
        raise HTTPException(422, "Unsupported interface language")

    version = ui_strings.catalog_version()
    if language == SOURCE_LANGUAGE:
        return TranslationsOut(language=language, version=version, status="complete",
                               translations={k: catalog[k].text for k in wanted}, fallback_keys=[])

    translatable = {k: catalog[k] for k in wanted if catalog[k].translate}
    hashes = {k: ui_strings.source_hash(s.text) for k, s in translatable.items()}
    cached = {
        row.source_hash: row.translated_text
        for row in db.scalars(select(TranslationCache).where(
            TranslationCache.language_code == language, TranslationCache.source_hash.in_(set(hashes.values()))
        ))
    } if hashes else {}

    missing = {hashes[k]: s for k, s in translatable.items() if hashes[k] not in cached}  # one entry per distinct text
    translated_now = 0
    if missing and provider is not None and not _provider_blocked():
        order = list(missing)
        try:
            outputs = provider.translate([missing[h].text for h in order], language)
            if len(outputs) != len(order):
                raise ValueError("count mismatch")
        except Exception:  # noqa: BLE001  any provider problem means fallback; details are never logged or returned
            logger.warning("Translation provider unavailable (language=%s, strings=%d)", language, len(order))
            _start_backoff()
        else:
            rows = [
                {"language_code": language, "source_hash": h, "source_text": missing[h].text, "translated_text": out.strip(), "origin": "machine"}
                for h, out in zip(order, outputs)
                if isinstance(out, str) and acceptable(missing[h], out)
            ]
            if len(rows) < len(order):
                logger.warning("Translation output rejected for %d of %d strings (language=%s)", len(order) - len(rows), len(order), language)
            if rows:
                _insert_if_absent(db, rows)
                translated_now = len(rows)
                cached = {  # re-read so a concurrent or manual row is what we return
                    row.source_hash: row.translated_text
                    for row in db.scalars(select(TranslationCache).where(
                        TranslationCache.language_code == language, TranslationCache.source_hash.in_(set(hashes.values()))
                    ))
                }

    translations: dict[str, str] = {}
    fallback_keys: list[str] = []
    for key in wanted:
        entry = catalog[key]
        if not entry.translate:
            translations[key] = entry.text
        elif hashes[key] in cached:
            translations[key] = cached[hashes[key]]
        else:
            translations[key] = entry.text
            fallback_keys.append(key)

    if not fallback_keys:
        status = "complete"
    elif len(fallback_keys) == len(translatable):
        status = "fallback"
    else:
        status = "partial"
    logger.info("translations language=%s keys=%d translated_now=%d fallback=%d status=%s", language, len(wanted), translated_now, len(fallback_keys), status)
    return TranslationsOut(language=language, version=version, status=status, translations=translations, fallback_keys=fallback_keys)
