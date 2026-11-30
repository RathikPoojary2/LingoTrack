"""Unit tests for the exercise definition rules (no database, no HTTP)."""
import pytest

from app.services.question_rules import InvalidQuestion, OptionSpec, QuestionSpec, assert_valid, validate_question


def spec(type, options, prompt="Question?", **kw):
    return QuestionSpec(type=type, prompt=prompt, options=tuple(options), **kw)


def choices(correct=1, total=4):
    return [OptionSpec(f"opt{i}", is_correct=i < correct) for i in range(total)]


# --- single choice -------------------------------------------------------------------

def test_valid_multiple_choice():
    assert validate_question(spec("multiple_choice", choices())) == []


@pytest.mark.parametrize("correct", [0, 2])
def test_choice_needs_exactly_one_correct(correct):
    assert "exactly one option must be correct" in validate_question(spec("multiple_choice", choices(correct)))


def test_choice_needs_two_options():
    assert validate_question(spec("multiple_choice", [OptionSpec("only", is_correct=True)]))


def test_duplicate_option_text_rejected():
    options = [OptionSpec("same", is_correct=True), OptionSpec("same")]
    assert any("duplicate" in e for e in validate_question(spec("multiple_choice", options)))


def test_choice_must_not_carry_positions_or_sides():
    options = [OptionSpec("a", is_correct=True, correct_position=1), OptionSpec("b")]
    assert validate_question(spec("multiple_choice", options))


# --- tiles ----------------------------------------------------------------------------

def test_valid_drag_drop():
    options = [OptionSpec("I", correct_position=1), OptionSpec("drink", correct_position=2), OptionSpec("eat")]
    assert validate_question(spec("drag_drop", options)) == []


def test_drag_drop_needs_distractor_and_contiguous_positions():
    no_distractor = [OptionSpec("I", correct_position=1), OptionSpec("drink", correct_position=2)]
    gap = [OptionSpec("I", correct_position=1), OptionSpec("drink", correct_position=3), OptionSpec("eat")]
    assert validate_question(spec("drag_drop", no_distractor))
    assert validate_question(spec("drag_drop", gap))


def test_valid_sentence_ordering_and_bad_variants():
    good = [OptionSpec("Das", correct_position=1), OptionSpec("ist", correct_position=2), OptionSpec("gut", correct_position=3)]
    assert validate_question(spec("sentence_ordering", good)) == []
    missing = [OptionSpec("Das", correct_position=1), OptionSpec("ist")]
    duplicate = [OptionSpec("Das", correct_position=1), OptionSpec("ist", correct_position=1)]
    assert validate_question(spec("sentence_ordering", missing))
    assert validate_question(spec("sentence_ordering", duplicate))


def test_fill_blank_rules():
    options = [OptionSpec("bin", correct_position=1), OptionSpec("bist")]
    assert validate_question(spec("fill_blank", options, prompt="Ich ___ Student.")) == []
    assert validate_question(spec("fill_blank", options, prompt="Ich bin Student."))  # no blank
    two_blanks = "___ ___ x"
    assert validate_question(spec("fill_blank", options, prompt=two_blanks))  # only one correct tile for two blanks


# --- matching ---------------------------------------------------------------------------

def pairs(n=2):
    out = []
    for i in range(n):
        out += [OptionSpec(f"L{i}", side="left", match_key=f"k{i}"), OptionSpec(f"R{i}", side="right", match_key=f"k{i}")]
    return out


def test_valid_matching():
    assert validate_question(spec("matching", pairs(3))) == []


def test_matching_rejects_unpaired_keys_and_single_pair():
    broken = pairs(2)[:-1]  # drops the last right-hand item
    assert validate_question(spec("matching", broken))
    assert validate_question(spec("matching", pairs(1)))


def test_matching_needs_side_and_key():
    assert validate_question(spec("matching", [OptionSpec("a"), OptionSpec("b")]))


# --- publishing requires media ----------------------------------------------------------------

def test_published_listening_needs_audio_but_unpublished_does_not():
    assert validate_question(spec("listening", choices()))
    assert validate_question(spec("listening", choices(), prompt_audio_ref="audio/x.mp3")) == []
    assert validate_question(spec("listening", choices(), is_published=False)) == []


def test_published_image_selection_needs_images_on_every_option():
    assert validate_question(spec("image_selection", choices()))
    with_images = [OptionSpec(f"o{i}", is_correct=i == 0, image_ref=f"img/{i}.png") for i in range(3)]
    assert validate_question(spec("image_selection", with_images)) == []


def test_unknown_type_and_bad_difficulty():
    assert validate_question(spec("essay", choices()))
    assert validate_question(spec("multiple_choice", choices(), difficulty=5))


def test_assert_valid_raises_with_all_errors():
    with pytest.raises(InvalidQuestion) as exc:
        assert_valid(spec("multiple_choice", choices(0)))
    assert exc.value.errors
