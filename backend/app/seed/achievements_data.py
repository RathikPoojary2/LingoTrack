"""Achievement definitions (mvp section 8G). The seed owns name, description, metric, threshold and order; admins own `is_active`.

Every threshold is reachable with the seeded German A1 content (25 words, 3 units, 3 challenges).
"""
from dataclasses import dataclass


@dataclass(frozen=True)
class AchievementSpec:
    code: str
    name: str
    description: str
    metric: str
    threshold: int
    icon: str
    sort_order: int


ACHIEVEMENTS = (
    AchievementSpec("first-steps", "First Steps", "Answer your first practice question correctly.", "correct_practice_answers", 1, "sprout", 10),
    AchievementSpec("warming-up", "Warming Up", "Answer 10 practice questions correctly.", "correct_practice_answers", 10, "flame", 20),
    AchievementSpec("practice-pro", "Practice Pro", "Answer 25 practice questions correctly.", "correct_practice_answers", 25, "target", 30),
    AchievementSpec("century", "Century", "Earn 100 XP.", "xp_total", 100, "star", 40),
    AchievementSpec("high-flyer", "High Flyer", "Earn 250 XP.", "xp_total", 250, "rocket", 50),
    AchievementSpec("unit-complete", "Unit Complete", "Pass your first unit.", "units_passed", 1, "flag", 60),
    AchievementSpec("path-finder", "Path Finder", "Pass 3 units.", "units_passed", 3, "map", 70),
    AchievementSpec("on-a-roll", "On a Roll", "Learn 3 days in a row.", "longest_streak", 3, "fire", 80),
    AchievementSpec("week-warrior", "Week Warrior", "Learn 7 days in a row.", "longest_streak", 7, "calendar", 90),
    AchievementSpec("word-collector", "Word Collector", "Meet 10 different words.", "words_encountered", 10, "book", 100),
    AchievementSpec("vocabulary-builder", "Vocabulary Builder", "Meet 25 different words.", "words_encountered", 25, "library", 110),
    AchievementSpec("word-master", "Word Master", "Master 5 words.", "words_mastered", 5, "crown", 120),
    AchievementSpec("perfectionist", "Perfectionist", "Score 100% in a unit challenge.", "perfect_challenges", 1, "trophy", 130),
)
