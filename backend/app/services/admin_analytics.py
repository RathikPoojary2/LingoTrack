"""Admin overview and analytics (mvp section 20). Every figure is aggregated from stored rows; nothing is sample data.

"Active" means a stored learning action (an answer or a challenge attempt) in the period. A "practice session" is
not a stored entity in this product, so practice activity is reported as practice answers (submission-based answers,
not challenge answers). Days are UTC. Unit/course completion counts "passed" units (permanent passes).
"""
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.models.course import Course, Section, Unit
from app.models.language import Language
from app.models.learning_settings import UserLearningSettings
from app.models.progress import ChallengeAttempt, QuestionAnswer, UnitProgress
from app.models.question import Question
from app.models.user import ROLE_ADMIN, ROLE_LEARNER, STATUS_DISABLED, User
from app.models.vocabulary import Vocabulary
from app.schemas.admin import (
    ActiveSummary, Analytics, CourseCompletion, DayCount, HardQuestion, LanguagePopularity, Overview, PracticeStats,
    TypePerformance, UnitCompletion,
)
from app.services import dashboard
from app.services.progress import percent_half_up


def _count(db: Session, model, *where) -> int:
    return db.scalar(select(func.count()).select_from(model).where(*where)) or 0


def _pct(part: int, whole: int) -> int:
    return percent_half_up(part, whole) if whole else 0


def _start(day: date) -> datetime:
    return datetime.combine(day, time.min, tzinfo=timezone.utc)


def active_user_ids(db: Session, since: datetime) -> set:
    answers = select(QuestionAnswer.user_id).where(QuestionAnswer.created_at >= since)
    attempts = select(ChallengeAttempt.user_id).where(ChallengeAttempt.submitted_at >= since)
    return {uid for (uid,) in db.execute(answers.union(attempts))}


def overview(db: Session, now: datetime | None = None) -> Overview:
    today = (now or dashboard.utc_now()).astimezone(timezone.utc).date()
    return Overview(
        users_total=_count(db, User), learners=_count(db, User, User.role == ROLE_LEARNER), admins=_count(db, User, User.role == ROLE_ADMIN),
        disabled_users=_count(db, User, User.status == STATUS_DISABLED),
        active_users_30d=len(active_user_ids(db, _start(today - timedelta(days=29)))),
        languages_active=_count(db, Language, Language.is_active),
        courses_total=_count(db, Course), courses_published=_count(db, Course, Course.is_published),
        units_total=_count(db, Unit), units_published=_count(db, Unit, Unit.is_published),
        vocabulary_total=_count(db, Vocabulary), questions_total=_count(db, Question),
        questions_published=_count(db, Question, Question.is_published),
    )


def _series(rows, first: date, last: date) -> list[DayCount]:
    by_day = {dashboard._as_date(day): count for day, count in rows}
    out, day = [], first
    while day <= last:
        out.append(DayCount(date=day, count=by_day.get(day, 0)))
        day += timedelta(days=1)
    return out


def analytics(db: Session, days: int, now: datetime | None = None) -> Analytics:
    today = (now or dashboard.utc_now()).astimezone(timezone.utc).date()
    first = today - timedelta(days=days - 1)
    since = _start(first)
    day = lambda column: dashboard._day_expression(db, column)

    new_users = _series(db.execute(select(day(User.created_at), func.count()).where(User.created_at >= since).group_by(day(User.created_at))), first, today)

    pairs_answers = select(QuestionAnswer.user_id.label("uid"), day(QuestionAnswer.created_at).label("d")).where(QuestionAnswer.created_at >= since)
    pairs_attempts = select(ChallengeAttempt.user_id.label("uid"), day(ChallengeAttempt.submitted_at).label("d")).where(ChallengeAttempt.submitted_at >= since)
    pairs = pairs_answers.union(pairs_attempts).subquery()
    active_users = _series(db.execute(select(pairs.c.d, func.count()).group_by(pairs.c.d)), first, today)
    active_summary = ActiveSummary(
        daily=len(active_user_ids(db, _start(today))), weekly=len(active_user_ids(db, _start(today - timedelta(days=6)))),
        monthly=len(active_user_ids(db, _start(today - timedelta(days=29)))),
    )

    names = {l.code: l.name for l in db.scalars(select(Language))}
    popular = [LanguagePopularity(language_code=code, name=names.get(code, code), learners=n) for code, n in db.execute(
        select(UserLearningSettings.learning_language_code, func.count()).group_by(UserLearningSettings.learning_language_code)
        .order_by(func.count().desc(), UserLearningSettings.learning_language_code))]

    started = {uid: n for uid, n in db.execute(select(UnitProgress.unit_id, func.count()).group_by(UnitProgress.unit_id))}
    passed = {uid: n for uid, n in db.execute(select(UnitProgress.unit_id, func.count()).where(UnitProgress.passed_at.is_not(None)).group_by(UnitProgress.unit_id))}
    unit_rows = db.execute(
        select(Unit.id, Unit.title, Course.slug, Course.id, Course.title).join(Section, Section.id == Unit.section_id).join(Course, Course.id == Section.course_id)
        .where(Unit.is_published, Section.is_published, Course.is_published).order_by(Course.slug, Section.sort_order, Unit.sort_order)).all()
    unit_completion = [UnitCompletion(unit_id=uid, title=title, course_slug=slug, started=started.get(uid, 0), passed=passed.get(uid, 0),
                                      completion_rate_percent=_pct(passed.get(uid, 0), started.get(uid, 0))) for uid, title, slug, _, _ in unit_rows]

    units_by_course: dict = defaultdict(set)
    course_titles = {}
    for uid, _, _, course_id, course_title in unit_rows:
        units_by_course[course_id].add(uid)
        course_titles[course_id] = course_title
    progress_rows = db.execute(select(UnitProgress.user_id, UnitProgress.unit_id, UnitProgress.passed_at.is_not(None))).all()
    course_completion = []
    for course_id, unit_ids in units_by_course.items():
        per_user: dict = defaultdict(lambda: [0, 0])  # user -> [started units, passed units]
        for user_id, unit_id, is_passed in progress_rows:
            if unit_id in unit_ids:
                per_user[user_id][0] += 1
                per_user[user_id][1] += int(bool(is_passed))
        finished = sum(1 for _, p in per_user.values() if p == len(unit_ids))
        course_completion.append(CourseCompletion(course_id=course_id, title=course_titles[course_id], learners_started=len(per_user),
                                                  learners_completed=finished, completion_rate_percent=_pct(finished, len(per_user))))

    practice_where = (QuestionAnswer.created_at >= since, QuestionAnswer.submission_id.is_not(None))
    total, correct, learners = db.execute(select(func.count(), func.coalesce(func.sum(case((QuestionAnswer.is_correct, 1), else_=0)), 0),
                                                 func.count(func.distinct(QuestionAnswer.user_id))).where(*practice_where)).one()
    practice = PracticeStats(answers_total=total, correct_answers=int(correct), accuracy_percent=_pct(int(correct), total), learners=learners,
                             answers_per_day=_series(db.execute(select(day(QuestionAnswer.created_at), func.count()).where(*practice_where)
                                                                .group_by(day(QuestionAnswer.created_at))), first, today))

    ok = func.coalesce(func.sum(case((QuestionAnswer.is_correct, 1), else_=0)), 0)
    performance = [TypePerformance(type=t, answers=n, correct=int(c), accuracy_percent=_pct(int(c), n)) for t, n, c in db.execute(
        select(Question.type, func.count(), ok).join(Question, Question.id == QuestionAnswer.question_id)
        .where(QuestionAnswer.created_at >= since).group_by(Question.type).order_by(Question.type))]
    hardest = [HardQuestion(question_id=qid, type=t, prompt=p, answers=n, accuracy_percent=_pct(int(c), n)) for qid, t, p, n, c in db.execute(
        select(Question.id, Question.type, Question.prompt, func.count(), ok).join(Question, Question.id == QuestionAnswer.question_id)
        .where(QuestionAnswer.created_at >= since).group_by(Question.id, Question.type, Question.prompt).having(func.count() >= 5)
        .order_by((ok * 1.0 / func.count()).asc(), func.count().desc(), Question.id).limit(10))]

    return Analytics(days=days, from_date=first, to_date=today, new_users=new_users, active_users=active_users, active_summary=active_summary,
                     popular_learning_languages=popular, unit_completion=unit_completion, course_completion=course_completion,
                     practice=practice, exercise_performance=performance, hardest_questions=hardest)
