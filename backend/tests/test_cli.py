"""Operator CLI: admin bootstrap and publishing the reviewed seed content. MOCKED: SQLite. Nothing here touches Neon."""
import pytest
from sqlalchemy import select

import app.db.session as db_session
from app import cli
from app.models.question import Question
from app.models.user import User
from app.seed.content import seed_id
from app.seed.content_data import COURSE, SECTION, UNITS
from tests.content_fixtures import client, login, seeded, session_factory, verifier  # noqa: F401


def role_of(factory, sub):
    with factory() as db:
        return db.scalar(select(User.role).where(User.google_sub == sub))


@pytest.fixture
def people(client, seeded):
    login(client, "alice-token")
    login(client, "bob-token")
    return seeded


def test_grant_and_revoke_admin_by_email(people):
    with people() as db:
        assert cli.set_role(db, "admin", email="ALICE@example.com").endswith("is now admin")  # case-insensitive
        assert cli.set_role(db, "admin", email="alice@example.com").endswith("is already admin")
        assert cli.set_role(db, "admin", email="bob@example.com").endswith("is now admin")
        assert cli.set_role(db, "learner", email="bob@example.com").endswith("is now learner")
    assert role_of(people, "google-sub-alice") == "admin" and role_of(people, "google-sub-bob") == "learner"


def test_grant_admin_by_user_id(people):
    with people() as db:
        bob = db.scalar(select(User).where(User.google_sub == "google-sub-bob"))
        assert cli.set_role(db, "admin", user_id=str(bob.id)).endswith("is now admin")


@pytest.mark.parametrize("kwargs, message", [
    ({}, "exactly one"), ({"email": "a@b.c", "user_id": "x"}, "exactly one"), ({"email": "nobody@example.com"}, "sign in with Google once"),
])
def test_role_changes_need_exactly_one_known_user(people, kwargs, message):
    with people() as db, pytest.raises(cli.CliError, match=message):
        cli.set_role(db, "admin", **kwargs)


def test_an_unknown_user_id_is_an_error(people):
    with people() as db, pytest.raises(cli.CliError, match="no user with that id"):
        cli.set_role(db, "admin", user_id="00000000-0000-0000-0000-000000000000")


def test_shared_emails_must_be_disambiguated(people):
    with people() as db:
        for user in db.scalars(select(User)):
            user.email = "same@example.com"
        db.commit()
        with pytest.raises(cli.CliError, match="several users"):
            cli.set_role(db, "admin", email="same@example.com")


def test_the_last_active_admin_cannot_be_removed(people):
    with people() as db:
        cli.set_role(db, "admin", email="alice@example.com")
        with pytest.raises(cli.CliError, match="last active admin"):
            cli.set_role(db, "learner", email="alice@example.com")
        cli.set_role(db, "admin", email="bob@example.com")
        assert cli.set_role(db, "learner", email="alice@example.com").endswith("is now learner")  # a second admin exists


def unpublish_reviewed(factory):
    with factory() as db:
        questions = [db.get(Question, seed_id("question", COURSE["slug"], SECTION["slug"], u.slug, str(i)))
                     for u in UNITS for i, q in enumerate(u.questions, 1) if i >= 11 and q.is_published]
        for q in questions:
            q.is_published = False
        db.commit()
        return [q.id for q in questions]


def test_publish_seeded_is_a_dry_run_by_default_and_publishes_only_reviewed_questions_on_apply(seeded):
    unpublished = unpublish_reviewed(seeded)  # the state of the live database: reviewed content exists but is unpublished
    assert len(unpublished) == 15  # 10 reviewed practice questions + 5 grammar questions
    with seeded() as db:
        dry = cli.publish_seeded(db, apply=False)
        assert len(dry) == 15
        assert all(not db.get(Question, qid).is_published for qid in unpublished)  # nothing changed
        applied = cli.publish_seeded(db, apply=True)
        assert len(applied) == 15 and all(db.get(Question, qid).is_published for qid in unpublished)
        assert cli.publish_seeded(db, apply=True) == []  # idempotent
        media = db.scalars(select(Question).where(Question.type.in_(["listening", "image_selection"]), Question.is_published)).all()
        assert media == []  # questions that still need audio or pictures are never published by this command


def test_publish_seeded_leaves_everything_else_alone(seeded):
    unpublish_reviewed(seeded)
    with seeded() as db:
        before = {q.id: (q.is_published, q.prompt, q.explanation) for q in db.scalars(select(Question))}
        cli.publish_seeded(db, apply=True)
        after = {q.id: (q.is_published, q.prompt, q.explanation) for q in db.scalars(select(Question))}
        changed = [k for k in before if before[k] != after[k]]
        assert len(changed) == 15 and all(not before[k][0] and after[k][0] and before[k][1:] == after[k][1:] for k in changed)


def test_main_runs_the_commands_against_the_configured_database(people, monkeypatch, capsys):
    monkeypatch.setattr(db_session, "get_sessionmaker", lambda: people)
    assert cli.main(["grant-admin", "--email", "alice@example.com"]) == 0
    assert "is now admin" in capsys.readouterr().out and role_of(people, "google-sub-alice") == "admin"
    assert cli.main(["grant-admin", "--email", "nobody@example.com"]) == 1
    assert "error:" in capsys.readouterr().err
    unpublish_reviewed(people)
    assert cli.main(["publish-seeded"]) == 0
    out = capsys.readouterr().out
    assert "Would publish (dry run" in out and "15 question(s)" in out
    assert cli.main(["publish-seeded", "--apply"]) == 0
    assert "Published 15 question(s)" in capsys.readouterr().out
    with pytest.raises(SystemExit):
        cli.main(["delete-everything"])
