"""Small text helpers for Language History: chunking, tokenising, claim anchors and subtitle timing."""
import re

_SENTENCE_END = re.compile(r"(?<=[.!?。！？])\s+")
_WORD = re.compile(r"[^\W_]+", re.UNICODE)
_YEAR_OR_NUMBER = re.compile(r"\b\d[\d.,]*\b")
_QUOTED = re.compile(r"[\"“„«]([^\"”“»]{8,}?)[\"”“»]")
_CJK = re.compile(r"[぀-ヿ㐀-䶿一-鿿가-힯]")

STOPWORDS = frozenset(
    "a an and are as at be by for from has have in is it its of on or that the this to was were which with who whom "
    "their his her they he she not but into than then also".split()
)

WORDS_PER_SECOND = 2.6      # about 155 words per minute, a measured documentary-narration pace
CJK_CHARS_PER_SECOND = 7.0
MIN_SENTENCE_SECONDS = 1.6
SENTENCE_GAP_SECONDS = 0.35
SCENE_TAIL_SECONDS = 0.8    # room for the visual transition after the last line


def normalise(text: str) -> str:
    return re.sub(r"\s+", " ", text.replace("’", "'")).strip().casefold()


def tokens(text: str) -> list[str]:
    return [t for t in (w.casefold() for w in _WORD.findall(text)) if t not in STOPWORDS and len(t) > 1]


def split_sentences(text: str) -> list[str]:
    return [s.strip() for s in _SENTENCE_END.split(text.strip()) if s.strip()]


def chunk_text(text: str, target: int = 700) -> list[str]:
    """Split on paragraphs, then sentences, into passages of roughly `target` characters (never cutting a sentence)."""
    chunks: list[str] = []
    current = ""
    for paragraph in (p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()):
        for sentence in split_sentences(paragraph):
            if current and len(current) + len(sentence) + 1 > target:
                chunks.append(current)
                current = sentence
            else:
                current = f"{current} {sentence}".strip()
        if current and len(current) >= target // 2:
            chunks.append(current)
            current = ""
    if current:
        chunks.append(current)
    return chunks


def numbers_in(text: str) -> set[str]:
    return {m.group(0).rstrip(".,").replace(",", "") for m in _YEAR_OR_NUMBER.finditer(text)}


def proper_names_in(text: str) -> set[str]:
    """Capitalised words that do not begin a sentence: the names a claim must be able to point to in its sources."""
    names: set[str] = set()
    for sentence in split_sentences(text) or [text]:
        words = sentence.split()
        for word in words[1:]:
            pieces = _WORD.findall(word)
            clean = pieces[0] if pieces else ""  # "Luther's" -> "Luther" (the possessive is not part of the name)
            if len(clean) > 2 and clean[0].isupper() and not clean.isupper():
                names.add(clean.casefold())
    return names


def quoted_segments(text: str) -> list[str]:
    return [m.group(1).strip() for m in _QUOTED.finditer(text)]


def _speech_seconds(sentence: str) -> float:
    cjk = len(_CJK.findall(sentence))
    if cjk > len(sentence) / 3:
        return cjk / CJK_CHARS_PER_SECOND
    return len(sentence.split()) / WORDS_PER_SECOND


def build_subtitles(narration: str) -> tuple[list[dict], float]:
    """Sentence-level subtitle segments with scene-relative timings, and the scene duration (seconds)."""
    cursor = 0.0
    segments: list[dict] = []
    for sentence in split_sentences(narration) or [narration.strip()]:
        length = max(MIN_SENTENCE_SECONDS, _speech_seconds(sentence))
        segments.append({"start": round(cursor, 2), "end": round(cursor + length, 2), "text": sentence})
        cursor += length + SENTENCE_GAP_SECONDS
    return segments, round(cursor + SCENE_TAIL_SECONDS, 2)
