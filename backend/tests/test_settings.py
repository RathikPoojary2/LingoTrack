"""Settings (mvp section 18): daily goal, notification preference, account info, language change keeps progress.

MOCKED: in-memory SQLite and a fake Google verifier.
"""
import pytest
from sqlalchemy import func, select

from app.models.progress import QuestionAnswer, UnitProgress, UserVocabulary
from tests.content_fixtures import client, login, onboard, seeded, session_factory, verifier  # noqa: F401
from tests.progress_helpers import correct_answer, new_id, questions_of
from tests.test_progress_security import start
from tests.test_revision import answer, uid


@pytest.fixture
def learner(client, seeded):
    onboard(client, unlock_all=False)
    return client


def put(client, **body):
    return client.put("/settings/preferences", json=body)


def test_access_rules(client, seeded):
    assert client.get("/settings").status_code == 401 and put(client, daily_goal_xp=30).status_code == 401
    login(client)
    assert client.get("/settings").json()["detail"] == "Onboarding required"
    assert put(client, daily_goal_xp=30).status_code == 403


def test_settings_page_shape_and_defaults(learner):
    body = learner.get("/settings").json()
    assert set(body) == {"account", "interface_language", "learning_language", "level", "daily_goal_xp", "notifications_enabled"}
    assert body["account"] == {"name": "Alice", "email": "alice@example.com", "picture_url": "https://pic/alice.png"}
    assert (body["interface_language"]["code"], body["learning_language"]["code"], body["level"]) == ("en", "de", "A1")
    assert body["daily_goal_xp"] == 20 and body["notifications_enabled"] is True
    assert "google-sub" not in str(body) and "id" not in body["account"]


def test_changing_the_daily_goal_is_stored_and_drives_the_dashboard(learner):
    body = put(learner, daily_goal_xp=45).json()
    assert body["daily_goal_xp"] == 45 and body["notifications_enabled"] is True
    assert learner.get("/settings").json()["daily_goal_xp"] == 45
    assert learner.get("/dashboard").json()["stats"]["daily_goal"]["target_xp"] == 45


def test_notification_preference_and_partial_updates(learner):
    assert put(learner, notifications_enabled=False).json()["notifications_enabled"] is False
    after = put(learner, daily_goal_xp=100).json()
    assert after["notifications_enabled"] is False and after["daily_goal_xp"] == 100  # the earlier choice is kept
    assert put(learner, notifications_enabled=True, daily_goal_xp=10).json() | {} == learner.get("/settings").json()


@pytest.mark.parametrize("goal", [10, 500])
def test_goal_boundaries_are_accepted(learner, goal):
    assert put(learner, daily_goal_xp=goal).json()["daily_goal_xp"] == goal


@pytest.mark.parametrize("body", [
    {"daily_goal_xp": 9}, {"daily_goal_xp": 501}, {"daily_goal_xp": 0}, {"daily_goal_xp": -5}, {"daily_goal_xp": "20"},
    {"daily_goal_xp": 20.5}, {"daily_goal_xp": True}, {"notifications_enabled": "yes"}, {"notifications_enabled": 1},
    {}, {"level": "B1"}, {"interface_language": "hi"}, {"user_id": "x"}, {"daily_goal_xp": None, "notifications_enabled": None},
])
def test_invalid_preferences_are_rejected_and_change_nothing(learner, body):
    before = learner.get("/settings").json()
    assert put(learner, **body).status_code == 422
    assert learner.get("/settings").json() == before


def test_one_learner_cannot_change_another_learners_settings(client, seeded):
    onboard(client, "alice-token", unlock_all=False)
    put(client, daily_goal_xp=77)
    onboard(client, "bob-token", unlock_all=False)
    assert client.get("/settings").json()["daily_goal_xp"] == 20
    put(client, daily_goal_xp=33)
    login(client, "alice-token")
    assert client.get("/settings").json()["daily_goal_xp"] == 77


def test_changing_the_learning_language_keeps_the_old_courses_progress(learner, seeded, session_factory):
    start(learner, seeded, "greetings")
    greetings = questions_of(seeded, "greetings", challenge=False)[0]
    answer(learner, greetings, True)

    def rows():
        with seeded() as db:
            return [db.scalar(select(func.count()).select_from(m)) for m in (UnitProgress, QuestionAnswer, UserVocabulary)]

    before = rows()
    assert learner.put("/onboarding/languages", json={"interface_language": "en", "learning_language": "es"}).status_code == 200
    assert rows() == before  # nothing was deleted or reset
    assert learner.get("/dashboard").json()["stats"]["course_progress"]["units_total"] == 0  # no Spanish course yet
    assert learner.put("/onboarding/languages", json={"interface_language": "en", "learning_language": "de"}).status_code == 200
    units = {u["slug"]: u for c in learner.get("/progress").json()["courses"] for u in c["units"]}
    assert units["greetings"]["status"] == "in_progress" and learner.get("/dashboard").json()["stats"]["xp_total"] == 10


def test_same_language_is_rejected_server_side(learner):
    response = learner.put("/onboarding/languages", json={"interface_language": "en", "learning_language": "en"})
    assert 400 <= response.status_code < 500
    assert learner.get("/settings").json()["learning_language"]["code"] == "de"
