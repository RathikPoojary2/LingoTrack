"""Which catalogue languages can be used for a Gemini Live speaking conversation, and what we can honestly say about each.

The language catalogue (the `languages` table) is the source of truth for WHICH languages exist. This module only adds what the
catalogue does not know: the writing system of a language and whether Google's Live API documents it as supported.

Honesty rules, enforced here and shown in the UI:
  * "documented" means Google's Live API documentation lists the language. It does NOT mean LingoTrack tested it. Nothing in
    this project has run a live audio check per language, so `verified_by_lingotrack` is always False until someone does.
  * Google publishes ONE list of Live API languages. It does not separately guarantee recognition quality, spoken-audio quality
    and transcript accuracy for each, so the three capabilities below share one status and the note says so.
  * The native-audio models choose the spoken language themselves (a language code cannot be set), so the language is enforced
    through the session instructions, and the UI tells the learner this.
"""
from dataclasses import dataclass

PROVIDER_DOC_URL = "https://ai.google.dev/gemini-api/docs/live-guide"

# BCP-47 codes of the Live API's documented languages (from the provider documentation above, as read on 2026-10-18).
DOCUMENTED_LIVE_LANGUAGES = frozenset(
    "af ak sq am ar hy as az eu be bn bs bg my ca ceb zh-Hans zh-Hant hr cs da nl en et fo fil fi fr gl ka de el gu ha he hi hu is "
    "id ga it ja kn kk km rw ko ku ky lo lv lt mk ms ml mt mi mr mn ne no nb or om ps fa pl pt-BR pt-PT pa qu ro rm ru sr sd si sk "
    "sl so st es sw sv tg ta te th tn tr tk uk ur uz vi cy fy wo yo zu".split()
)

# Catalogue codes that Google lists under a regional or script-specific code. The catalogue says "zh" (Mandarin) and "pt" (Portuguese);
# the documentation lists zh-Hans / zh-Hant and pt-BR / pt-PT. Sanskrit ("sa") and Konkani ("kok") are NOT listed, so they stay unsupported.
LIVE_ALIASES = {"zh": "zh-Hans", "pt": "pt-BR"}

# The writing system a transcript should use. Languages not listed here simply show no script label.
SCRIPTS = {
    "en": "Latin", "de": "Latin", "fr": "Latin", "es": "Latin", "it": "Latin", "pt": "Latin", "nl": "Latin", "sv": "Latin", "pl": "Latin", "tr": "Latin",
    "hi": "Devanagari", "mr": "Devanagari", "ne": "Devanagari", "kn": "Kannada", "ta": "Tamil", "te": "Telugu", "ml": "Malayalam",
    "bn": "Bengali", "gu": "Gujarati", "pa": "Gurmukhi", "or": "Odia", "ur": "Arabic (Nastaliq)", "ar": "Arabic",
    "ja": "Japanese (Kanji, Hiragana and Katakana)", "ko": "Hangul", "zh-Hans": "Simplified Chinese", "zh-Hant": "Traditional Chinese",
    "as": "Bengali-Assamese", "sa": "Devanagari", "kok": "Devanagari",
    "ru": "Cyrillic", "uk": "Cyrillic", "el": "Greek", "he": "Hebrew", "th": "Thai",
}

CAPABILITY_NOTE = (
    "Google lists this language for the Live API. LingoTrack has not run its own audio test for it, and Google does not publish "
    "separate guarantees for recognition, spoken audio and transcript accuracy. Accuracy can vary by accent and background noise."
)
UNSUPPORTED_NOTE = "Google's Live API documentation does not list this language, so voice conversation is not offered for it."


@dataclass(frozen=True)
class Capabilities:
    status: str  # "documented" | "unsupported"
    input_recognition: str
    audio_output: str
    text_transcript: str
    verified_by_lingotrack: bool
    note: str


def base_code(code: str) -> str:
    return code.split("-")[0].lower()


def is_documented(code: str) -> bool:
    code = LIVE_ALIASES.get(code, code)
    return code in DOCUMENTED_LIVE_LANGUAGES or base_code(code) in DOCUMENTED_LIVE_LANGUAGES


def script_for(code: str) -> str | None:
    return SCRIPTS.get(code) or SCRIPTS.get(LIVE_ALIASES.get(code, "")) or SCRIPTS.get(base_code(code))


def capabilities_for(code: str) -> Capabilities:
    if is_documented(code):
        return Capabilities("documented", "documented", "documented", "documented", False, CAPABILITY_NOTE)
    return Capabilities("unsupported", "unsupported", "unsupported", "unsupported", False, UNSUPPORTED_NOTE)
