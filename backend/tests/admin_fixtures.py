"""Helpers for admin tests (MOCKED: SQLite + fake Google). Admin roles are set directly in the test database, exactly as
the real `python -m app.cli grant-admin` does; signing in with Google never creates an admin."""
from sqlalchemy import select

from app.models.user import User
from tests.content_fixtures import login, onboard


def set_role(factory, sub, role="admin", status=None):
    with factory() as db:
        user = db.scalar(select(User).where(User.google_sub == sub))
        user.role = role
        if status:
            user.status = status
        db.commit()
        return str(user.id)


def as_admin(client, factory, credential="alice-token", sub="google-sub-alice"):
    """Sign in as Alice and make her an admin. The session cookie carries no role: the role is read from the database."""
    login(client, credential)
    set_role(factory, sub)
    return client


def as_learner(client, credential="bob-token", onboarded=True):
    if onboarded:
        onboard(client, credential, unlock_all=False)
    else:
        login(client, credential)
    return client


def user_id(factory, sub):
    with factory() as db:
        return str(db.scalar(select(User.id).where(User.google_sub == sub)))
