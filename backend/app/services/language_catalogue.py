"""What the learner-facing catalogue says about each language beyond its database row.

`learning_status` is honest about content: a language is "available" only when the catalogue marks it learnable (which the project does only
after its beginner course is seeded). Languages that are planned but have no course yet are "coming_soon" and cannot be chosen, so nobody
is offered a path with no lessons. `speaking_status` comes from speaking_languages and means only what that module's notes say.
"""
from typing import Literal

from app.models.language import Language
from app.services import speaking_languages

# Every language LingoTrack intends to teach (the interface-only languages hi/kn/ta/te are included: they are planned learning languages too).
PLANNED_LEARNING = frozenset(
    "en de es fr it ja hi kn ta te ml bn mr gu pa or ur as sa kok ko zh pt ar ru".split()
)

LearningStatus = Literal["available", "coming_soon", "not_offered"]


def learning_status(language: Language) -> LearningStatus:
    if language.is_learning_language:
        return "available"
    return "coming_soon" if language.code in PLANNED_LEARNING else "not_offered"


def speaking_status(code: str) -> Literal["documented", "unsupported"]:
    return speaking_languages.capabilities_for(code).status  # type: ignore[return-value]
