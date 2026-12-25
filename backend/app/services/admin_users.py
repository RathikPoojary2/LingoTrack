"""Admin user management (mvp section 20): search, per-user learning figures, account status.

Learning figures are computed from stored rows (XP, activity days, passed units), never from sample data. Admin roles
are NOT changed through the API: the first admin is created with `python -m app.cli grant-admin`.

This section manages LEARNERS only. Admin accounts are never listed, opened or changed here: they are treated as "not found",
so an admin's details are not shown to anyone through the Users screen (not even to other admins).
"""
import uuid
from collections import defaultdict
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import false, func, or_, select
from sqlalchemy.orm import Session

from app.models.achievement import UserAchievement
from app.models.progress import ChallengeAttempt, QuestionAnswer, UnitProgress
from app.models.user import ROLE_ADMIN, STATUS_DISABLED, User
from app.schemas.admin import AdminUserDetail, AdminUserItem, AdminUserPage, CourseProgressBrief
from app.services import auth_sessions, dashboard, mastery
from app.services import progress as progress_service


def _stats(db: Session, users: list[User], today) -> dict[uuid.UUID, dict]:
    ids = [u.id for u in users]
    stats = {i: {"xp": 0, "days": set(), "units": 0} for i in ids}
    if not ids:
        return stats
    for model, column in ((QuestionAnswer, QuestionAnswer.user_id), (ChallengeAttempt, ChallengeAttempt.user_id)):
        for user_id, xp in db.execute(select(column, func.coalesce(func.sum(model.xp_awarded), 0)).where(column.in_(ids)).group_by(column)):
            stats[user_id]["xp"] += int(xp)
    practice = select(QuestionAnswer.user_id.label("uid"), dashboard._day_expression(db, QuestionAnswer.created_at).label("day")).where(
        QuestionAnswer.user_id.in_(ids), QuestionAnswer.submission_id.is_not(None), QuestionAnswer.is_correct)
    attempts = select(ChallengeAttempt.user_id.label("uid"), dashboard._day_expression(db, ChallengeAttempt.submitted_at).label("day")).where(
        ChallengeAttempt.user_id.in_(ids))
    for user_id, day in db.execute(practice.union(attempts)):
        stats[user_id]["days"].add(dashboard._as_date(day))
    for user_id, count in db.execute(
        select(UnitProgress.user_id, func.count()).where(UnitProgress.user_id.in_(ids), UnitProgress.passed_at.is_not(None)).group_by(UnitProgress.user_id)
    ):
        stats[user_id]["units"] = count
    return stats


def _item(user: User, stat: dict, today) -> dict:
    current, longest, _ = dashboard.streak_lengths(stat["days"], today)
    s = user.learning_settings
    return dict(
        id=user.id, name=user.name, email=user.email, role=user.role, status=user.status,
        onboarding_completed=s is not None,
        interface_language=s.interface_language if s else None, learning_language=s.learning_language if s else None,
        level=s.level if s else None, xp_total=stat["xp"], current_streak=current, longest_streak=longest,
        units_completed=stat["units"], created_at=user.created_at, last_active_at=user.last_active_at,
    )


def list_users(db: Session, q: str | None, status: str | None, role: str | None, limit: int, offset: int) -> AdminUserPage:
    query = select(User).where(User.role != ROLE_ADMIN)  # learners only
    if q and q.strip():
        pattern = progress_service._like_pattern(q)
        query = query.where(or_(func.lower(User.name).like(pattern, escape="\\"), func.lower(User.email).like(pattern, escape="\\")))
    if status:
        query = query.where(User.status == status)
    if role == ROLE_ADMIN:
        query = query.where(false())  # kept for older callers: there are no admins in this list
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    users = list(db.scalars(query.order_by(User.created_at.desc(), User.id).limit(limit).offset(offset)))
    today = dashboard.utc_now().date()
    stats = _stats(db, users, today)
    return AdminUserPage(items=[AdminUserItem(**_item(u, stats[u.id], today)) for u in users], total=total, limit=limit, offset=offset)


def get_user(db: Session, user_id: uuid.UUID) -> AdminUserDetail:
    user = db.get(User, user_id)
    if user is None or user.role == ROLE_ADMIN:  # an admin account is never shown here
        raise HTTPException(404, "User not found")
    today = dashboard.utc_now().date()
    stat = _stats(db, [user], today)[user.id]
    states = mastery.word_states(db, user) if user.learning_settings else {}
    course = None
    if user.learning_settings:
        units = progress_service.unit_states(db, user)
        done = sum(1 for s in units.values() if s.status == progress_service.COMPLETED)
        course = CourseProgressBrief(units_completed=done, units_total=len(units), percent=progress_service.percent_half_up(done, len(units)) if units else 0)
    return AdminUserDetail(
        **_item(user, stat, today),
        daily_goal_xp=user.learning_settings.daily_goal_xp if user.learning_settings else None,
        words_encountered=len(states), words_mastered=sum(1 for s in states.values() if s.status == mastery.MASTERED),
        answers_total=db.scalar(select(func.count()).select_from(QuestionAnswer).where(QuestionAnswer.user_id == user.id)) or 0,
        achievements_earned=db.scalar(select(func.count()).select_from(UserAchievement).where(UserAchievement.user_id == user.id)) or 0,
        course_progress=course,
    )


def set_status(db: Session, admin: User, user_id: uuid.UUID, new_status: str) -> AdminUserDetail:
    user = db.get(User, user_id)
    if user is None or user.role == ROLE_ADMIN:  # admins (including yourself) are not part of this section
        raise HTTPException(404, "User not found")
    if user.status != new_status:
        user.status = new_status
        if new_status == STATUS_DISABLED:
            auth_sessions.revoke_all_user_sessions(db, user.id, reason="user_disabled")
        db.commit()
    return get_user(db, user_id)
