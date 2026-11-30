"""Builds full UnitSpec courses from compact, hand-authored lesson tables (one table per language).

Each language file contains its OWN words, sentences, grammar frames and conversation situations, written for that language
(for example Japanese uses particles and polite forms, French uses articles and negation, Spanish uses ser/estar). The builder only
turns those tables into the standard exercise types (multiple choice, matching, sentence ordering, drag and drop, fill in the blank)
using the same validated builders as the German course. It never translates or copies content between languages.

Questions are always asked in English (the question text has one language per question), so the answer options for
meaning questions are English meanings. Interface-language meanings (Hindi, and for the English course also Kannada,
Tamil and Telugu) are stored as vocabulary / sentence translations and shown on the word and sentence cards.
"""
import re
from dataclasses import dataclass, field, replace

from app.seed.content_data import SentenceSpec, UnitSpec, VocabSpec, blank, choice, drag_drop, matching, ordering

PUNCT = "¿?¡!.,;:…。、！？，；：「」()\"'’“”।॥۔؟،؛"  # includes the Devanagari danda and the Urdu/Arabic full stop, question mark, comma and semicolon


@dataclass(frozen=True)
class Word:
    word: str
    pron: str
    en: str
    tr: tuple[str, ...]  # translations in the course's interface languages, in `langs` order


@dataclass(frozen=True)
class Sent:
    text: str
    en: str
    tr: tuple[str, ...]
    tiles: tuple[str, ...] | None = None  # explicit tiles (required for languages written without spaces)


@dataclass(frozen=True)
class Frame:
    prompt: str  # contains ___
    en: str
    answer: str
    wrong: tuple[str, ...]
    why: str


@dataclass(frozen=True)
class Convo:
    prompt: str
    right: str
    wrong: tuple[str, ...]
    why: str
    words: tuple[str, ...] = ()


@dataclass(frozen=True)
class Order:
    """A free ordering exercise: an English instruction/question and the target-language tiles in order."""
    prompt: str
    tiles: tuple[str, ...]
    why: str


@dataclass(frozen=True)
class Draft:
    slug: str
    title: str
    goal: str
    intro: str
    words: tuple[Word, ...]
    sents: tuple[Sent, ...]
    frames: tuple[Frame, ...] = ()
    convo: tuple[Convo, ...] = ()
    orders: tuple[Order, ...] = ()
    pairs: tuple[tuple[str, str], ...] = ()  # extra matching pairs (target, language-neutral cue such as a digit or emoji)
    meaning_questions: bool = True  # False for the English course: there is no neutral language to ask meanings in


@dataclass
class CourseBundle:
    course: dict
    curriculum: list  # [(section dict, tuple[UnitSpec])]
    meanings: dict = field(default_factory=dict)  # lang -> (words {word: meaning}, sentences {text: translation})


def _norm(text: str) -> str:
    return " ".join(re.sub(f"[{re.escape(PUNCT)}]", " ", text.lower()).split())


def words_in(text: str, vocab: tuple[Word, ...], spaced: bool, tiles: tuple[str, ...] = ()) -> tuple[str, ...]:
    """Vocabulary words used in `text`. For languages written without spaces a short word (under 3 characters) only counts when it is a
    whole tile of the sentence, so a particle such as に is not 'found' inside every longer word."""
    found = []
    t = _norm(text)
    for w in vocab:
        n = _norm(w.word)
        if not n:
            continue
        if spaced:
            hit = f" {n} " in f" {t} "
        elif len(n) >= 3:
            hit = n in t.replace(" ", "")
        else:
            hit = n in tiles
        if hit and w.word not in found:
            found.append(w.word)
    return tuple(found)


def native_tiles(sent: Sent) -> tuple[str, ...]:
    if sent.tiles is not None:
        return sent.tiles
    return tuple(tok for tok in (re.sub(f"[{re.escape(PUNCT)}]", " ", sent.text)).split() if tok)


def english_tiles(text: str) -> tuple[str, ...]:
    return tuple(tok for tok in text.replace("—", " ").split() if tok.strip(PUNCT))


def _clean(tok: str) -> str:
    return tok.strip(PUNCT)


def _distractors(items: list[str], i: int, own: str, count: int = 3) -> list[str]:
    out: list[str] = []
    n = len(items)
    step = 1
    while len(out) < count and step <= n * 2:
        cand = items[(i + step * 2 - 1) % n]
        if cand != own and cand not in out:
            out.append(cand)
        step += 1
    return out


def _lang(q, name: str):
    """Re-word the German-specific prompt/hint of the shared builders for this course's language."""
    return replace(q, prompt=q.prompt.replace("German", name), hint=q.hint.replace("German", name) if q.hint else q.hint)


def build_unit(d: Draft, order: int, spaced: bool, language: str) -> UnitSpec:
    vocab = tuple(VocabSpec(w.word, w.pron, w.en) for w in d.words)
    sentences = tuple(SentenceSpec(s.text, s.en) for s in d.sents)
    qs = []
    en = [w.en for w in d.words]
    wd = [w.word for w in d.words]

    if d.meaning_questions:
        for i, w in enumerate(d.words):
            qs.append(choice(f'What does "{w.word}" mean?', w.en, _distractors(en, i, w.en), words=(w.word,),
                             explanation=f'"{w.word}" means "{w.en}".'))
        for i, w in enumerate(d.words):
            if i % 2 == 0:
                qs.append(choice(f'Which word means "{w.en}"?', w.word, _distractors(wd, i, w.word), words=(w.word,), challenge=True,
                                 explanation=f'"{w.word}" means "{w.en}".'))
        for start in range(0, len(d.words) - 3, 4):
            grp = d.words[start:start + 4]
            qs.append(_lang(matching([(w.word, w.en) for w in grp], explanation="; ".join(f"{w.word} = {w.en}" for w in grp) + "."), language))
    for pairs_start in range(0, len(d.pairs) - 1, 4):
        grp = d.pairs[pairs_start:pairs_start + 4]
        if len(grp) >= 2:
            qs.append(_neutral_matching(grp, d, spaced))

    other_words = [english_tiles(s.en) for s in d.sents]
    for i, s in enumerate(d.sents if d.meaning_questions else ()):
        tiles = native_tiles(s)
        link = words_in(s.text, d.words, spaced, tiles)
        if len(tiles) >= 2 and len({*tiles}) == len(tiles):
            qs.append(_lang(ordering(s.en, list(tiles), words=link, explanation=f'"{s.text}" means "{s.en}".', challenge=(i == len(d.sents) - 1)), language))
        eng = [_clean(t) for t in english_tiles(s.en)]
        if len(eng) >= 3 and len({*eng}) == len(eng):
            spare = next((_clean(t) for j, ts in enumerate(other_words) if j != i for t in ts if _clean(t) and _clean(t) not in eng and (_clean(t).islower() or _clean(t) == "I")), None)
            if spare:
                qs.append(drag_drop(s.text, eng, [spare], words=link, explanation=f'"{s.text}" means "{s.en}".'))
    for fi, f in enumerate(d.frames):
        filled = f.prompt.replace("___", f.answer)
        # courses without meaning drills keep their first grammar blank for practice so practice and mastery have material
        qs.append(blank(f.prompt, f.en, [f.answer], list(f.wrong), words=words_in(filled, d.words, spaced), challenge=d.meaning_questions or fi >= 1,
                        difficulty=2, explanation=f.why))
    for c in d.convo:
        qs.append(choice(c.prompt, c.right, list(c.wrong), words=c.words or words_in(c.right, d.words, spaced), challenge=True, explanation=c.why))
    for oi, o in enumerate(d.orders):
        sentence = " ".join(o.tiles)
        qs.append(_lang(ordering(o.prompt, list(o.tiles), words=words_in(sentence, d.words, spaced), explanation=o.why, difficulty=2,
                                 challenge=oi == len(d.orders) - 1 and not d.meaning_questions), language))
    return UnitSpec(slug=d.slug, title=d.title, goal=d.goal, intro=d.intro, sort_order=order, vocabulary=vocab, sentences=sentences,
                    questions=tuple(qs))


def _neutral_matching(group, d: Draft, spaced: bool):
    link = tuple(dict.fromkeys(w for target, _ in group for w in words_in(target, d.words, spaced)))
    q = matching([(t, c) for t, c in group], explanation="; ".join(f"{t} = {c}" for t, c in group) + ".")
    # matching() links the target-side texts; keep only real vocabulary words
    return replace(q, words=link, prompt="Match each word with the picture or number it stands for.")


def build_course(*, slug: str, code: str, language: str, title: str, description: str, sections: list, langs: tuple[str, ...], spaced: bool = True) -> CourseBundle:
    """sections: [(section dict (slug, title, goal), [Draft, ...])]. The first section is sort_order 1, and so on."""
    curriculum = []
    meanings = {lang: ({}, {}) for lang in langs}
    for s_order, (section, drafts) in enumerate(sections, 1):
        units = []
        for u_order, d in enumerate(drafts, 1):
            units.append(build_unit(d, u_order, spaced, language))
            for w in d.words:
                if len(w.tr) != len(langs):
                    raise ValueError(f"{d.slug}: word '{w.word}' needs {len(langs)} translations")
                for lang, text in zip(langs, w.tr):
                    meanings[lang][0][w.word] = text
            for s in d.sents:
                if len(s.tr) != len(langs):
                    raise ValueError(f"{d.slug}: sentence '{s.text}' needs {len(langs)} translations")
                for lang, text in zip(langs, s.tr):
                    meanings[lang][1][s.text] = text
        curriculum.append(({**section, "sort_order": s_order, "is_published": True}, tuple(units)))
    course = {"slug": slug, "language_code": code, "level": "A1", "title": title, "description": description, "is_published": True}
    return CourseBundle(course=course, curriculum=curriculum, meanings=meanings)


# --- compact constructors used by the per-language tables ---------------------------------------------
def W(word, pron, en, *tr):
    return Word(word, pron, en, tuple(tr))


def S(text, en, *tr, tiles=None):
    return Sent(text, en, tuple(tr), tuple(tiles) if tiles else None)


def F(prompt, en, answer, wrong, why):
    return Frame(prompt, en, answer, tuple(wrong), why)


def C(prompt, right, wrong, why, words=()):
    return Convo(prompt, right, tuple(wrong), why, tuple(words))


def O(prompt, tiles, why):
    return Order(prompt, tuple(tiles), why)


def U(slug, title, goal, intro, words, sents, frames=(), convo=(), orders=(), pairs=(), meaning_questions=True):
    return Draft(slug, title, goal, intro, tuple(words), tuple(sents), tuple(frames), tuple(convo), tuple(orders), tuple(pairs), meaning_questions)
