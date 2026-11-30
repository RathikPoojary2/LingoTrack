"""Operator commands. Run from backend/:

    python -m app.cli grant-admin --email you@example.com     # the person must have signed in once with Google
    python -m app.cli revoke-admin --email you@example.com
    python -m app.cli publish-seeded                          # dry run: lists reviewed seed questions still unpublished
    python -m app.cli publish-seeded --apply                  # publishes exactly those (after re-validating each)

These change the database named by DATABASE_URL, so run them only against a database you intend to change. Nothing
here deletes data. Admin roles are never granted by signing in and never by the HTTP API.
"""
import argparse
import sys
import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.question import Question
from app.models.user import ROLE_ADMIN, ROLE_LEARNER, User
from app.seed.content import seed_id
from app.seed.content_data import COURSE, SECTION, UNITS
from app.services.question_rules import validate_question


class CliError(Exception):
    pass


def _find_user(db: Session, email: str | None, user_id: str | None) -> User:
    if bool(email) == bool(user_id):
        raise CliError("give exactly one of --email or --user-id")
    if user_id:
        user = db.get(User, uuid.UUID(user_id))
        if user is None:
            raise CliError("no user with that id")
        return user
    matches = list(db.scalars(select(User).where(func.lower(User.email) == email.strip().lower())))
    if not matches:
        raise CliError("no user with that email; they must sign in with Google once first")
    if len(matches) > 1:
        raise CliError("several users share that email; use --user-id")
    return matches[0]


def set_role(db: Session, role: str, email: str | None = None, user_id: str | None = None) -> str:
    user = _find_user(db, email, user_id)
    if user.role == role:
        return f"{user.id} is already {role}"
    if role == ROLE_LEARNER:
        admins = db.scalar(select(func.count()).select_from(User).where(User.role == ROLE_ADMIN, User.status == "active")) or 0
        if admins <= 1:
            raise CliError("refusing to remove the last active admin")
    user.role = role
    db.commit()
    return f"{user.id} is now {role}"


def seeded_unpublished(db: Session) -> list[tuple[Question, str]]:
    """Questions the seed marks as published (reviewed) that are still unpublished in this database."""
    out = []
    for unit in UNITS:
        for order, spec in enumerate(unit.questions, 1):
            if not spec.is_published:
                continue
            question = db.get(Question, seed_id("question", COURSE["slug"], SECTION["slug"], unit.slug, str(order)))
            if question is not None and not question.is_published:
                errors = validate_question(spec)
                if errors:
                    raise CliError(f"{unit.slug} question {order} is not valid: {'; '.join(errors)}")
                out.append((question, spec.prompt))
    return out


def publish_seeded(db: Session, apply: bool) -> list[str]:
    pending = seeded_unpublished(db)
    if apply:
        for question, _ in pending:
            question.is_published = True
        db.commit()
    return [f"{question.id}  {prompt}" for question, prompt in pending]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("grant-admin", "revoke-admin"):
        p = sub.add_parser(name)
        p.add_argument("--email")
        p.add_argument("--user-id")
    publish = sub.add_parser("publish-seeded")
    publish.add_argument("--apply", action="store_true", help="actually publish (default is a dry run)")
    args = parser.parse_args(argv)

    from app.db.session import dispose_engine, get_sessionmaker

    try:
        with get_sessionmaker()() as db:
            if args.command in ("grant-admin", "revoke-admin"):
                print(set_role(db, ROLE_ADMIN if args.command == "grant-admin" else ROLE_LEARNER, args.email, args.user_id))
            else:
                lines = publish_seeded(db, args.apply)
                print(("Published" if args.apply else "Would publish (dry run; add --apply)") + f" {len(lines)} question(s)")
                for line in lines:
                    print(" ", line)
        return 0
    except CliError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    finally:
        dispose_engine()


if __name__ == "__main__":
    raise SystemExit(main())
