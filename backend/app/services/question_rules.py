"""Structural rules for exercise definitions (mvp.md section 12).

Used by the content seed today and by the admin question APIs later, so a malformed question
(for example one with no correct answer) can never be stored through either path.
"""
from collections import Counter
from dataclasses import dataclass, field

from app.models.question import QUESTION_TYPES

BLANK_MARKER = "___"
SINGLE_CHOICE_TYPES = ("multiple_choice", "image_selection", "listening")


class InvalidQuestion(ValueError):
    def __init__(self, errors: list[str]):
        super().__init__("; ".join(errors))
        self.errors = errors


@dataclass(frozen=True)
class OptionSpec:
    text: str
    is_correct: bool = False
    correct_position: int | None = None
    side: str | None = None
    match_key: str | None = None
    image_ref: str | None = None
    audio_ref: str | None = None


@dataclass(frozen=True)
class QuestionSpec:
    type: str
    prompt: str
    options: tuple[OptionSpec, ...]
    hint: str | None = None
    explanation: str | None = None
    difficulty: int = 1
    is_challenge: bool = False
    is_published: bool = True
    prompt_image_ref: str | None = None
    prompt_audio_ref: str | None = None
    text_language_code: str = "en"
    # Vocabulary words (the unit's `word` text) this question exercises. Drives mastery and revision (Feature 07).
    words: tuple[str, ...] = ()


def _positions_ok(positions: list[int], expected: int) -> bool:
    return sorted(positions) == list(range(1, expected + 1))


def validate_question(spec: QuestionSpec) -> list[str]:
    """Return a list of problems; empty means the question is well-formed."""
    errors: list[str] = []
    options = spec.options

    if spec.type not in QUESTION_TYPES:
        return [f"unknown question type '{spec.type}'"]
    if not spec.prompt.strip():
        errors.append("prompt is empty")
    if not 1 <= spec.difficulty <= 3:
        errors.append("difficulty must be 1..3")
    if len(options) < 2:
        errors.append("a question needs at least 2 options")

    texts = Counter((o.side, o.text) for o in options)
    errors += [f"duplicate option text '{t}'" for (_, t), n in texts.items() if n > 1]

    if spec.type in SINGLE_CHOICE_TYPES:
        if sum(o.is_correct for o in options) != 1:
            errors.append("exactly one option must be correct")
        if any(o.correct_position is not None or o.side or o.match_key for o in options):
            errors.append("choice questions must not use positions, sides or match keys")

    elif spec.type == "drag_drop":
        positioned = [o.correct_position for o in options if o.correct_position is not None]
        if not positioned or not _positions_ok(positioned, len(positioned)):
            errors.append("correct tiles need unique contiguous positions starting at 1")
        if len(positioned) == len(options):
            errors.append("add at least one distractor tile")
        if any(o.side or o.match_key or o.is_correct for o in options):
            errors.append("tile questions use positions only")

    elif spec.type == "sentence_ordering":
        positions = [o.correct_position for o in options]
        if None in positions or not _positions_ok(positions, len(options)):
            errors.append("every tile needs a unique position 1..n")
        if any(o.side or o.match_key or o.is_correct for o in options):
            errors.append("tile questions use positions only")

    elif spec.type == "fill_blank":
        blanks = spec.prompt.count(BLANK_MARKER)
        positioned = [o.correct_position for o in options if o.correct_position is not None]
        if blanks < 1:
            errors.append(f"prompt must contain '{BLANK_MARKER}'")
        elif not _positions_ok(positioned, blanks):
            errors.append("correct tiles must fill the blanks with positions 1..blanks")
        if len(positioned) == len(options):
            errors.append("add at least one distractor tile")
        if any(o.side or o.match_key or o.is_correct for o in options):
            errors.append("tile questions use positions only")

    elif spec.type == "matching":
        if any(o.side not in ("left", "right") or not o.match_key for o in options):
            errors.append("matching options need a side and a match key")
        else:
            left = Counter(o.match_key for o in options if o.side == "left")
            right = Counter(o.match_key for o in options if o.side == "right")
            if left != right or any(n != 1 for n in left.values()):
                errors.append("every match key must appear exactly once on each side")
            if len(left) < 2:
                errors.append("matching needs at least 2 pairs")
        if any(o.is_correct or o.correct_position is not None for o in options):
            errors.append("matching uses match keys only")

    if spec.is_published:
        if spec.type == "listening" and not spec.prompt_audio_ref:
            errors.append("a published listening question needs prompt_audio_ref")
        if spec.type == "image_selection" and not all(o.image_ref for o in options):
            errors.append("a published image_selection question needs an image on every option")

    return errors


def assert_valid(spec: QuestionSpec) -> None:
    errors = validate_question(spec)
    if errors:
        raise InvalidQuestion(errors)
