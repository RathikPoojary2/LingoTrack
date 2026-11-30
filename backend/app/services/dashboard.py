"""Read-only learner dashboard (mvp §8), computed from stored Feature 05 data. Nothing here writes.

Days are UTC. "XP earned today" (reward) and "activity today" (engagement, drives the streak) are separate
measures: a repeated correct answer or a failed challenge is activity but earns no XP.
"""
from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import Date, cast, func, literal_column, select
from sqlalchemy.orm import Session

from app.models.progress import ChallengeAttempt, QuestionAnswer
from app.models.user import User
from app.schemas.dashboard import (
    ContinueLearning,
    CourseProgressSummary,
    DailyGoal,
    DashboardOut,
    PathPreviewItem,
    Stats,
    Streak,
    Welcome,
)
from app.services import progress as progress_service
from app.services import achievements as achievements_service
from app.services import revision as revision_service

PREVIEW_LENGTH = 5


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _day_expression(db: Session, column):
    """The UTC calendar date of a timestamp column, independent of the database session time zone."""
    if db.get_bind().dialect.name == "postgresql":
        # 'UTC' is rendered as a literal, not a bind parameter: PostgreSQL only accepts GROUP BY <expression> when it is
        # textually identical to the SELECT expression, and two bind parameters are never "identical".
        return cast(func.timezone(literal_column("'UTC'"), column), Date)
    return func.date(column)  # SQLite (tests): timestamps are stored as UTC wall-clock text


def _as_date(value) -> date:
    return value if isinstance(value, date) else date.fromisoformat(str(value))


def activity_days(db: Session, user: User) -> set[date]:
    """UTC dates with a correct practice answer or a submitted challenge attempt (failed ones included)."""
    practice = select(_day_expression(db, QuestionAnswer.created_at).label("day")).where(
        QuestionAnswer.user_id == user.id,
        QuestionAnswer.submission_id.is_not(None),  # practice rows only; challenge answers belong to an attempt
        QuestionAnswer.is_correct,
    )
    challenge = select(_day_expression(db, ChallengeAttempt.submitted_at).label("day")).where(ChallengeAttempt.user_id == user.id)
    return {_as_date(day) for (day,) in db.execute(practice.union(challenge))}


def streak_lengths(days: set[date], today: date) -> tuple[int, int, date | None]:
    """(current, longest, last active date). Current ends today, or yesterday if nothing has happened yet today."""
    if not days:
        return 0, 0, None
    longest = run = 0
    previous = None
    for day in sorted(days):
        run = run + 1 if previous is not None and day - previous == timedelta(days=1) else 1
        longest = max(longest, run)
        previous = day
    anchor = today if today in days else today - timedelta(days=1)
    current = 0
    while anchor in days:
        current += 1
        anchor -= timedelta(days=1)
    return current, longest, max(days)


def _xp(db: Session, user: User, since: datetime | None = None, until: datetime | None = None) -> int:
    answers = select(func.coalesce(func.sum(QuestionAnswer.xp_awarded), 0)).where(QuestionAnswer.user_id == user.id)
    attempts = select(func.coalesce(func.sum(ChallengeAttempt.xp_awarded), 0)).where(ChallengeAttempt.user_id == user.id)
    if since is not None:
        answers = answers.where(QuestionAnswer.created_at >= since, QuestionAnswer.created_at < until)
        attempts = attempts.where(ChallengeAttempt.submitted_at >= since, ChallengeAttempt.submitted_at < until)
    return int(db.scalar(answers) or 0) + int(db.scalar(attempts) or 0)


def get_dashboard(db: Session, user: User, now: datetime | None = None) -> DashboardOut:
    moment = (now or utc_now()).astimezone(timezone.utc)
    today = moment.date()
    start = datetime.combine(today, time.min, tzinfo=timezone.utc)
    settings = user.learning_settings

    days = activity_days(db, user)
    current, longest, last_active = streak_lengths(days, today)
    earned_today = _xp(db, user, start, start + timedelta(days=1))

    state_map = progress_service.unit_states(db, user)
    states = list(state_map.values())
    completed = sum(1 for s in states if s.status == progress_service.COMPLETED)

    index = next((i for i, s in enumerate(states) if s.status in (progress_service.AVAILABLE, progress_service.IN_PROGRESS)), None)
    continue_learning = None
    preview: list[PathPreviewItem] = []
    if index is not None:
        current_state = states[index]
        in_section = [s for s in states if s.section.id == current_state.section.id]
        section_done = sum(1 for s in in_section if s.status == progress_service.COMPLETED)
        continue_learning = ContinueLearning(
            unit_id=current_state.unit.id, unit_title=current_state.unit.title, section_title=current_state.section.title,
            status=current_state.status, section_units_completed=section_done, section_units_total=len(in_section),
            section_percent=progress_service.percent_half_up(section_done, len(in_section)),
        )
        preview = [
            PathPreviewItem(unit_id=s.unit.id, title=s.unit.title, section_title=s.section.title, status=s.status, is_locked=s.is_locked)
            for s in states[index:index + PREVIEW_LENGTH]
        ]

    return DashboardOut(
        as_of_date=today,
        welcome=Welcome(
            name=user.name, picture_url=user.picture_url, interface_language=settings.interface_language,
            learning_language=settings.learning_language, level=settings.level,
        ),
        stats=Stats(
            xp_total=_xp(db, user),
            streak=Streak(current=current, longest=longest, active_today=today in days, last_active_date=last_active),
            daily_goal=DailyGoal(target_xp=settings.daily_goal_xp, earned_today_xp=earned_today, met=earned_today >= settings.daily_goal_xp),
            course_progress=CourseProgressSummary(
                units_completed=completed, units_total=len(states),
                percent=progress_service.percent_half_up(completed, len(states)) if states else 0,
            ),
        ),
        continue_learning=continue_learning,
        path_preview=preview,
        revision=revision_service.revision_block(db, user, state_map),
        achievements=achievements_service.dashboard_block(db, user, moment),
    )
