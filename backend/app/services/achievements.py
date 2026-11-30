"""Achievements (mvp section 8G): milestones derived from stored learning data and awarded idempotently.

Each active definition names a `metric` (computed from stored rows, never from client input) and a threshold. Awarding
inserts into user_achievements with ON CONFLICT DO NOTHING on the composite primary key, so repeated requests,
retries and concurrent requests can never create a duplicate or change an earned_at. Earned achievements are never
revoked, even if content is later unpublished.

Evaluation runs after learning activity (best effort: a failure here must never break the learner's answer) and when
the learner opens GET /achievements. The dashboard only reads.
"""
import logging
from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.upsert import insert_ignore
from app.models.achievement import Achievement, UserAchievement
from app.models.progress import ChallengeAttempt, QuestionAnswer, UnitProgress, UserVocabulary
from app.models.user import User
from app.schemas.achievements import (
    AchievementItem, AchievementList, AchievementsBlock, NextAchievement, RecentAchievement,
)
from app.services import dashboard, mastery

logger = logging.getLogger(__name__)


def _correct_practice_answers(db: Session, user: User, _today) -> int:
    return db.scalar(select(func.count()).select_from(QuestionAnswer).where(
        QuestionAnswer.user_id == user.id, QuestionAnswer.submission_id.is_not(None), QuestionAnswer.is_correct)) or 0


def _xp_total(db: Session, user: User, _today) -> int:
    return dashboard._xp(db, user)


def _longest_streak(db: Session, user: User, today) -> int:
    return dashboard.streak_lengths(dashboard.activity_days(db, user), today)[1]


def _units_passed(db: Session, user: User, _today) -> int:
    return db.scalar(select(func.count()).select_from(UnitProgress).where(
        UnitProgress.user_id == user.id, UnitProgress.passed_at.is_not(None))) or 0


def _words_encountered(db: Session, user: User, _today) -> int:
    return db.scalar(select(func.count()).select_from(UserVocabulary).where(UserVocabulary.user_id == user.id)) or 0


def _words_mastered(db: Session, user: User, _today) -> int:
    return sum(1 for s in mastery.word_states(db, user).values() if s.status == mastery.MASTERED)


def _perfect_challenges(db: Session, user: User, _today) -> int:
    return db.scalar(select(func.count()).select_from(ChallengeAttempt).where(
        ChallengeAttempt.user_id == user.id, ChallengeAttempt.correct_count == ChallengeAttempt.total_count)) or 0


METRICS = {
    "correct_practice_answers": _correct_practice_answers,
    "xp_total": _xp_total,
    "longest_streak": _longest_streak,
    "units_passed": _units_passed,
    "words_encountered": _words_encountered,
    "words_mastered": _words_mastered,
    "perfect_challenges": _perfect_challenges,
}


def metric_values(db: Session, user: User, metrics: set[str], now: datetime | None = None) -> dict[str, int]:
    today = (now or dashboard.utc_now()).astimezone(timezone.utc).date()
    return {name: int(METRICS[name](db, user, today)) for name in metrics if name in METRICS}


def _active(db: Session) -> list[Achievement]:
    return list(db.scalars(select(Achievement).where(Achievement.is_active).order_by(Achievement.sort_order, Achievement.code)))


def _earned(db: Session, user: User) -> dict:
    return {a_id: at for a_id, at in db.execute(
        select(UserAchievement.achievement_id, UserAchievement.earned_at).where(UserAchievement.user_id == user.id))}


def evaluate(db: Session, user: User, now: datetime | None = None) -> list[Achievement]:
    """Award every newly reached achievement. Idempotent and race-safe; returns the ones awarded by THIS call."""
    earned = _earned(db, user)
    pending = [a for a in _active(db) if a.id not in earned and a.metric in METRICS]
    if not pending:
        return []
    values = metric_values(db, user, {a.metric for a in pending}, now)
    newly = []
    for achievement in pending:
        if values[achievement.metric] >= achievement.threshold:
            if insert_ignore(db, UserAchievement, [{"user_id": user.id, "achievement_id": achievement.id}], ["user_id", "achievement_id"]):
                newly.append(achievement)
    if newly:
        db.commit()
    return newly


def evaluate_safely(db: Session, user: User) -> None:
    """Called after learning activity. Any failure is logged and swallowed: it must never break the learner's answer."""
    try:
        newly = evaluate(db, user)
    except Exception:  # noqa: BLE001
        db.rollback()
        logger.exception("Achievement evaluation failed")
        return
    from app.services import email_triggers  # local import: email_triggers builds on dashboard/progress, like this module

    email_triggers.after_learning_activity(db, user, newly)


def _percent(current: int, threshold: int) -> int:
    return min(100, (current * 100) // threshold)


def list_for_user(db: Session, user: User, now: datetime | None = None) -> AchievementList:
    definitions = _active(db)
    earned = _earned(db, user)
    pending = {a.metric for a in definitions if a.id not in earned and a.metric in METRICS}
    values = metric_values(db, user, pending, now) if pending else {}
    items = []
    for a in definitions:
        done = a.id in earned
        current = a.threshold if done else values.get(a.metric, 0)
        items.append(AchievementItem(
            code=a.code, name=a.name, description=a.description, icon=a.icon, earned=done,
            earned_at=mastery.as_utc(earned[a.id]) if done else None, current=current, threshold=a.threshold,
            percent=100 if done else _percent(current, a.threshold),
        ))
    return AchievementList(earned_count=sum(1 for i in items if i.earned), total_count=len(definitions), achievements=items)


def dashboard_block(db: Session, user: User, now: datetime | None = None) -> AchievementsBlock:
    """Read-only summary for the dashboard: never awards anything."""
    listing = list_for_user(db, user, now)
    earned = sorted((i for i in listing.achievements if i.earned), key=lambda i: i.earned_at, reverse=True)
    unearned = sorted((i for i in listing.achievements if not i.earned), key=lambda i: (-i.percent, i.threshold, i.code))
    nxt = unearned[0] if unearned else None
    return AchievementsBlock(
        earned_count=listing.earned_count, total_count=listing.total_count,
        recent=[RecentAchievement(code=i.code, name=i.name, icon=i.icon, earned_at=i.earned_at) for i in earned[:3]],
        next=NextAchievement(code=nxt.code, name=nxt.name, icon=nxt.icon, current=nxt.current, threshold=nxt.threshold, percent=nxt.percent) if nxt else None,
    )
