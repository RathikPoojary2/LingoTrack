"""The closed catalog of interface strings that can be translated (mvp §7).

Clients ask for catalog KEYS; they never send text. That bounds provider spend (this list x the interface
languages, once each, because the cache is permanent) and guarantees learning-language content (words, sentences,
questions, hints, explanations) can never reach the translator. Add strings here, one reviewed line at a time, as
the frontend needs them. Never put learning-language content, names, numbers or user data in this catalog.

A string with `translate=False` (for example a product name) is always returned as written. Placeholders such as
{xp} must survive translation unchanged; the service rejects any provider output that changes them.
"""
import hashlib
import re
from dataclasses import dataclass

PLACEHOLDER = re.compile(r"\{[a-z_][a-z0-9_]*\}")


@dataclass(frozen=True)
class UiString:
    key: str
    text: str  # English source
    translate: bool = True

    @property
    def placeholders(self) -> list[str]:
        return sorted(PLACEHOLDER.findall(self.text))


def _entries() -> tuple[UiString, ...]:
    return (
        # mvp §9 learner sidebar
        UiString("nav.dashboard", "Dashboard"),
        UiString("nav.learn", "Learn"),
        UiString("nav.practice", "Practice"),
        UiString("nav.revision", "Revision"),
        UiString("nav.vocabulary", "Vocabulary"),
        UiString("nav.settings", "Settings"),
        UiString("nav.logout", "Logout"),
        # mvp §7 examples of translatable elements
        UiString("action.continue_learning", "Continue Learning"),
        UiString("action.check_answer", "Check Answer"),
        UiString("feedback.correct", "Correct"),
        UiString("action.try_again", "Try Again"),
        UiString("action.complete", "Complete"),
        UiString("unit.complete", "Unit Complete"),
        # mvp §6 onboarding
        UiString("onboarding.start_learning", "Start Learning"),
        UiString("action.continue", "Continue"),
        # mvp §13 feedback
        UiString("feedback.excellent", "Excellent!"),
        UiString("feedback.almost", "Almost! Let's try again."),
        # mvp §16-17 revision and vocabulary
        UiString("action.start_revision", "Start Revision"),
        UiString("status.mastered", "Mastered"),
        UiString("status.learning", "Learning"),
        UiString("status.needs_review", "Needs Review"),
    )


CATALOG: dict[str, UiString] = {entry.key: entry for entry in _entries()}
MAX_KEYS = 200


def source_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def catalog_version(catalog: dict[str, UiString] | None = None) -> str:
    """Changes whenever any key or English text changes, so a client can tell its local copy is stale."""
    entries = sorted((catalog or CATALOG).values(), key=lambda e: e.key)
    digest = hashlib.sha256("\n".join(f"{e.key}\x00{e.text}\x00{int(e.translate)}" for e in entries).encode("utf-8"))
    return digest.hexdigest()[:12]
