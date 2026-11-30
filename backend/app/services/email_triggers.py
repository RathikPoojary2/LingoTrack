"""Where real application events become email events.

Every entry point here is best effort: a failure is logged and swallowed, because an email problem must never break
registration, answering a question, or finishing a unit. Learning triggers do nothing at all (no queries) unless an email
provider is configured.
"""
import logging
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.models.achievement import Achievement, UserAchievement
from app.models.email import CATEGORY_ACHIEVEMENT, CATEGORY_REMINDER, EmailDelivery
from app.models.user import STATUS_ACTIVE, User
from app.services import dashboard, email_service, progress as progress_service
from app.services.email_events import (
    AchievementEarned, CourseCompleted, Event, LearnerInactive, StreakMilestone, UserRegistered,
)
from app.services.email_provider import build_provider

logger = logging.getLogger(__name__)


def emit_safely(db: Session, event: Event) -> None:
    try:
        email_service.emit(db, event)
    except Exception:  # noqa: BLE001
        db.rollback()
        logger.exception("Could not record email event %s", getattr(event, "event_type", "?"))


def on_user_registered(db: Session, user: User) -> None:
    """Called once, right after the first Google sign-in created the account."""
    emit_safely(db, UserRegistered(user_id=user.id))


def _ready(settings: Settings) -> bool:
    return build_provider(settings) is not None


def after_learning_activity(db: Session, user: User, newly_awarded: list[Achievement]) -> None:
    """Called after the learner's answer/unit/challenge was saved and achievements were evaluated."""
    settings = get_settings()
    if not _ready(settings) or user.learning_settings is None:
        return
    # Switched off or unsubscribed: nothing to record (and no personal data to keep).
    if not email_service.has_consent(db, user, CATEGORY_ACHIEVEMENT):
        return
    try:
        _achievement_emails(db, user, newly_awarded)
        _streak_email(db, user, settings)
        _course_emails(db, user)
    except Exception:  # noqa: BLE001
        db.rollback()
        logger.exception("Learning email triggers failed")


def _achievement_emails(db: Session, user: User, newly: list[Achievement]) -> None:
    if not newly:
        return
    # Several badges can unlock at once (for example the first time an old account is evaluated): celebrate the biggest one.
    top = max(newly, key=lambda a: (a.threshold, a.sort_order))
    earned = len(list(db.scalars(select(UserAchievement.achievement_id).where(UserAchievement.user_id == user.id))))
    total = len(list(db.scalars(select(Achievement.id).where(Achievement.is_active))))
    emit_safely(db, AchievementEarned(
        user_id=user.id, code=top.code, name=top.name, description=top.description, icon=top.icon,
        earned_count=max(earned, 1), total_count=max(total, earned, 1), xp_total=dashboard._xp(db, user),
    ))


def _streak_email(db: Session, user: User, settings: Settings) -> None:
    today = dashboard.utc_now().date()
    current, _longest, last_active = dashboard.streak_lengths(dashboard.activity_days(db, user), today)
    if current in settings.streak_milestones and last_active is not None:
        emit_safely(db, StreakMilestone(
            user_id=user.id, days=current, streak_start=last_active - timedelta(days=current - 1), xp_total=dashboard._xp(db, user),
        ))


def _course_emails(db: Session, user: User) -> None:
    for course in progress_service.get_progress(db, user, None).courses:
        if course.units_total > 0 and course.units_completed == course.units_total:
            language = user.learning_settings.learning_language
            emit_safely(db, CourseCompleted(
                user_id=user.id, course_id=course.course_id, course_title=course.title, language_name=language.name,
                level=course.level, units_completed=course.units_completed, xp_total=dashboard._xp(db, user),
            ))


# ---------------------------------------------------------------- scheduled: inactivity reminders
def inactive_candidates(db: Session, settings: Settings, now: datetime) -> list[tuple[User, date]]:
    """Active, onboarded learners whose last practice day is old enough, but not so old that they have clearly left."""
    today = now.astimezone(timezone.utc).date()
    out = []
    for user in db.scalars(select(User).where(User.status == STATUS_ACTIVE)):
        if user.learning_settings is None:
            continue
        _cur, _longest, last_active = dashboard.streak_lengths(dashboard.activity_days(db, user), today)
        if last_active is None:
            continue  # never practised: that is onboarding, not inactivity
        away = (today - last_active).days
        if settings.email_inactivity_days <= away <= settings.email_inactivity_max_age_days:
            out.append((user, last_active))
    return out


def schedule_inactivity_reminders(db: Session, settings: Settings | None = None, now: datetime | None = None,
                                  apply: bool = False, stats: dict | None = None) -> list[str]:
    """Queue one reminder per inactive learner who has not switched reminders off or unsubscribed (never closer than EMAIL_INACTIVITY_MIN_GAP_DAYS).

    `stats`, when given, is filled with: inactive (qualify by inactivity alone), no_consent (skipped: opted
    out), too_soon (skipped: reminded recently) and qualifying (would be, or were, queued).
    """
    settings = settings or get_settings()
    now = now or email_service.utcnow()
    today = now.astimezone(timezone.utc).date()
    lines = []
    stats = stats if stats is not None else {}
    stats.update(inactive=0, no_consent=0, too_soon=0, qualifying=0)
    for user, last_active in inactive_candidates(db, settings, now):
        stats["inactive"] += 1
        if not email_service.has_consent(db, user, CATEGORY_REMINDER):
            stats["no_consent"] += 1
            continue
        recent = db.scalar(
            select(EmailDelivery.id).where(
                EmailDelivery.user_id == user.id, EmailDelivery.event_type == LearnerInactive.event_type,
                EmailDelivery.status.in_(("queued", "sending", "retrying", "accepted", "delivered")),
                EmailDelivery.created_at >= now - timedelta(days=settings.email_inactivity_min_gap_days),
            )
        )
        if recent is not None:
            stats["too_soon"] += 1
            continue
        stats["qualifying"] += 1
        event = LearnerInactive(
            user_id=user.id, days_inactive=(today - last_active).days, last_active_on=last_active,
            xp_total=dashboard._xp(db, user), longest_streak=dashboard.streak_lengths(dashboard.activity_days(db, user), today)[1],
            language_name=user.learning_settings.learning_language.name,
        )
        if apply:
            row = email_service.emit(db, event, settings, now)
            lines.append(f"{row.status if row else 'none'}: reminder for user {user.id} (away {event.days_inactive} days)")
        else:
            lines.append(f"would remind user {user.id} (away {event.days_inactive} days)")
    return lines
