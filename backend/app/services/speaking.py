"""Speaking practice sessions (mvp section 19): hand the browser a one-use Gemini Live token for a locked scenario.

A session costs real money on a paid service, so each learner is limited (5 per hour, 20 per rolling day) with a
Retry-After on refusal. A provider failure does not use up the learner's allowance. The limits live in this process
(per instance), the same documented limitation as the translation limiter. Nothing is stored: the token is returned
once and never logged; the permanent key never leaves the server.
"""
import logging
import math
import threading
import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy.orm import Session

from sqlalchemy import select

from app.models.language import Language
from app.models.learning_settings import LEVELS
from app.models.user import User
from app.schemas.speaking import (
    AdventureOut, AudioFormats, CapabilitiesOut, CharacterOut, LocationOut, QuestOut, RewardOut, ScenarioList, ScenarioOut, SpeakingDefaults,
    SpeakingLanguageOut, SpeakingOptions, SpeakingSessionOut,
)
from app.services import speaking_languages
from app.services.speaking_characters import CHARACTERS, DEFAULT_CHARACTER, Character
from app.services.speaking_quests import LOCATIONS, QUESTS, Quest, quests_in, recommended_location
from app.services.speaking_provider import WEBSOCKET_URL, SpeakingProvider, SpeakingUnavailable
from app.services.speaking_scenarios import SCENARIOS, Scenario, build_instruction

logger = logging.getLogger(__name__)

SESSIONS_PER_HOUR = 5
SESSIONS_PER_DAY = 20
HOUR, DAY = 3600.0, 86400.0
TOKEN_LIFETIME = timedelta(minutes=20)       # the whole conversation (reconnect with session resumption inside it)
START_WINDOW = timedelta(minutes=2)          # the socket must be opened within this time
UNAVAILABLE = "Speaking practice is currently unavailable"

_clock = time.monotonic  # replaced in tests
_lock = threading.Lock()
_issued: dict[uuid.UUID, deque] = defaultdict(deque)


def reset_state() -> None:
    with _lock:
        _issued.clear()


def _reserve(user_id: uuid.UUID) -> float:
    """Take one slot of the learner's allowance (429 when none is left). Returns the reservation id (its timestamp)."""
    now = _clock()
    with _lock:
        window = _issued[user_id]
        while window and now - window[0] >= DAY:
            window.popleft()
        last_hour = [t for t in window if now - t < HOUR]
        if len(last_hour) >= SESSIONS_PER_HOUR:
            retry = math.ceil(HOUR - (now - last_hour[0]))
            raise HTTPException(429, "Too many speaking sessions; try again later", headers={"Retry-After": str(max(1, retry))})
        if len(window) >= SESSIONS_PER_DAY:
            retry = math.ceil(DAY - (now - window[0]))
            raise HTTPException(429, "Daily speaking practice limit reached; try again later", headers={"Retry-After": str(max(1, retry))})
        window.append(now)
        return now


def _release(user_id: uuid.UUID, reservation: float) -> None:
    with _lock:
        try:
            _issued[user_id].remove(reservation)
        except ValueError:
            pass


def list_scenarios(available: bool) -> ScenarioList:
    return ScenarioList(available=available, scenarios=[ScenarioOut(id=s.id, title=s.title, description=s.description) for s in SCENARIOS.values()])


def _language_out(lang: Language, user: User) -> SpeakingLanguageOut:
    caps = speaking_languages.capabilities_for(lang.code)
    prefs = user.learning_settings
    return SpeakingLanguageOut(
        code=lang.code, name=lang.name, native_name=lang.native_name, flag=lang.flag, script=speaking_languages.script_for(lang.code), text_direction=lang.text_direction,
        supported=caps.status == "documented",
        is_saved_learning_language=prefs.learning_language_code == lang.code,
        is_interface_language=prefs.interface_language_code == lang.code,
        capabilities=CapabilitiesOut(
            status=caps.status, input_recognition=caps.input_recognition, audio_output=caps.audio_output,
            text_transcript=caps.text_transcript, verified_by_lingotrack=caps.verified_by_lingotrack, note=caps.note,
        ),
    )


def catalogue(db: Session) -> list[Language]:
    """Every active language in the catalogue (the single source of truth; nothing is hardcoded here)."""
    return list(db.scalars(select(Language).where(Language.is_active).order_by(Language.sort_order, Language.name)))


def options(db: Session, user: User, available: bool) -> SpeakingOptions:
    """Everything the speaking setup screen needs, built from the live catalogue and the learner's saved settings."""
    prefs = user.learning_settings
    langs = [_language_out(lang, user) for lang in catalogue(db)]
    usable = {lang.code for lang in langs if lang.supported}
    saved = prefs.learning_language_code
    fallback = saved if saved in usable else ("en" if "en" in usable else next(iter(sorted(usable)), saved))
    return SpeakingOptions(
        available=available, languages=langs,
        scenarios=[ScenarioOut(id=sc.id, title=sc.title, description=sc.description) for sc in SCENARIOS.values()],
        levels=list(LEVELS),
        defaults=SpeakingDefaults(language=fallback, level=prefs.level, scenario=next(iter(SCENARIOS))),
        fallback_language=fallback, provider_doc_url=speaking_languages.PROVIDER_DOC_URL,
    )


def resolve_language(db: Session, user: User, code: str | None) -> Language:
    """The conversation language for ONE session: validated against the catalogue and the documented Live API languages.
    It never touches the learner's saved learning or interface language."""
    wanted = code or user.learning_settings.learning_language_code
    lang = db.get(Language, wanted)
    if lang is None or not lang.is_active:
        raise HTTPException(404, "Language not found")
    if not speaking_languages.is_documented(lang.code):
        raise HTTPException(422, f"Voice conversation is not available for {lang.name}. Choose another language.")
    return lang


def character_out(c: Character) -> CharacterOut:
    return CharacterOut(
        id=c.id, name=c.name, title=c.title, description=c.description, personality=c.personality, style=c.style, topics=list(c.topics), scenarios=list(c.scenarios),
        min_level=c.min_level, max_level=c.max_level, voice=c.voice, avatar=c.avatar,
    )


def quest_out(q: Quest) -> QuestOut:
    return QuestOut(
        id=q.id, location_id=q.location, title=q.title, description=q.description, level=q.level, character_id=q.character, scenario=q.scenario,
        objectives=list(q.objectives), completion=q.completion, vocabulary_topics=list(q.vocabulary_topics), hints=list(q.hints),
        reward=RewardOut(xp=q.reward_xp), min_learner_turns=q.min_learner_turns,
    )


def adventure(user: User) -> AdventureOut:
    """The Adventure Map: five locations with their quests, and the characters. Static definitions; the only learner-specific part is
    which location matches the saved level. Nothing is locked, and progress states are not reported because nothing is stored."""
    level = user.learning_settings.level
    here = recommended_location(level)
    return AdventureOut(
        learner_level=level, recommended_location=here, default_character=DEFAULT_CHARACTER,
        locations=[
            LocationOut(
                id=loc.id, name=loc.name, tagline=loc.tagline, description=loc.description, level_from=loc.level_from, level_to=loc.level_to,
                order=loc.order, recommended=loc.id == here, quests=[quest_out(q) for q in quests_in(loc.id)],
            )
            for loc in LOCATIONS.values()
        ],
        characters=[character_out(c) for c in CHARACTERS.values()],
    )


def resolve_character_and_quest(character_id: str | None, quest_id: str | None) -> tuple[Character | None, Quest | None]:
    """Validate the ids against our own tables. A quest brings its own character; an unknown id is a 404, never a silent default."""
    quest = None
    if quest_id:
        quest = QUESTS.get(quest_id)
        if quest is None:
            raise HTTPException(404, "Quest not found")
    wanted = quest.character if quest else character_id
    character = None
    if wanted:
        character = CHARACTERS.get(wanted)
        if character is None:
            raise HTTPException(404, "Character not found")
    return character, quest


def create_session(
    db: Session, user: User, scenario_id: str, provider: SpeakingProvider | None, model: str, language: str | None = None, level: str | None = None,
    character_id: str | None = None, quest_id: str | None = None,
) -> SpeakingSessionOut:
    scenario = SCENARIOS.get(scenario_id)
    if scenario is None:
        raise HTTPException(404, "Scenario not found")
    character, quest = resolve_character_and_quest(character_id, quest_id)
    if quest is not None:  # a quest sets its own role, setting and opening (and the topic id it belongs to)
        scenario = Scenario(
            id=quest.scenario, title=quest.title, description=quest.description, role=quest.role, setting=quest.setting, opening=quest.opening,
        )
    if provider is None:  # no Gemini key configured: say so plainly, never fake a session
        raise HTTPException(503, UNAVAILABLE)

    settings = user.learning_settings
    lang = resolve_language(db, user, language)  # 404 / 422 before any allowance is used or any token is requested
    chosen_level = level or settings.level
    instruction = build_instruction(
        scenario, lang.name, settings.interface_language.name, chosen_level, native_name=lang.native_name, script=speaking_languages.script_for(lang.code),
        character=character, quest=quest,
    )
    reservation = _reserve(user.id)
    now = datetime.now(timezone.utc)
    expires, start_by = now + TOKEN_LIFETIME, now + START_WINDOW
    try:
        # the voice is passed only when a character has one, so a provider written before characters existed keeps working
        issued = provider.create_token(model, instruction, expires, start_by, **({"voice": character.voice} if character else {}))
    except SpeakingUnavailable:
        _release(user.id, reservation)  # a failure on our side or Google's must not use up the learner's allowance
        logger.warning("Gemini Live token request failed (scenario=%s)", scenario_id)
        raise HTTPException(503, UNAVAILABLE)
    except Exception as exc:  # noqa: BLE001  never let a provider bug become a 500 with details
        _release(user.id, reservation)
        # Only the exception TYPE is logged: its message or traceback could contain request headers or the API key.
        logger.error("Unexpected error while creating a speaking session: %s", type(exc).__name__)
        raise HTTPException(503, UNAVAILABLE)

    logger.info(
        "speaking session issued scenario=%s language=%s level=%s character=%s quest=%s", scenario_id, lang.code, chosen_level,
        character.id if character else "-", quest.id if quest else "-",
    )  # never the token
    return SpeakingSessionOut(
        token=issued.token, websocket_url=WEBSOCKET_URL, model=f"models/{model}",
        setup_message={"setup": {"model": f"models/{model}"}},
        scenario=ScenarioOut(id=scenario.id, title=scenario.title, description=scenario.description),
        audio=AudioFormats(input="audio/pcm;rate=16000", output="audio/pcm;rate=24000"),
        expires_at=expires, new_session_expires_at=start_by,
        language=_language_out(lang, user), level=chosen_level,
        start_cue=f"Begin the conversation now, speaking only {lang.name}.",
        character=character_out(character) if character else None, quest=quest_out(quest) if quest else None,
    )
