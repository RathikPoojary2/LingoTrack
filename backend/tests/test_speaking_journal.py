"""Persistent Speaking Journal tests (POST /speaking/journal, GET /speaking/journal, GET /speaking/journal/{entry_id}).

MOCKED: in-memory SQLite, fake Google verifier, and deterministic fake LLM; nothing touches Neon or Google.
"""
import time
import uuid
from datetime import datetime, timedelta, timezone

from app.models.speaking_journal import SpeakingJournalEntry
from app.services.speaking_feedback import FeedbackUnavailable, get_feedback_llm
from app.services.speaking_journal import (
    clear_shutdown_signal,
    shutdown_journal_workers,
    wait_for_pending_jobs,
)
from tests.content_fixtures import client, login, onboard, seeded, session_factory, verifier  # noqa: F401
from tests.test_speaking_agents import ANALYST, PRACTICE, QUEST_ALL, TURNS, TeamLLM


def _payload(client_session_id: str = "sess-001", **extra):
    base = {
        "client_session_id": client_session_id,
        "language": "de",
        "level": "A1",
        "scenario": "free",
        "duration_seconds": 42,
        "turns": TURNS,
        "character": "jack",
        "quest": "village-merchant",
    }
    base.update(extra)
    return base


def test_speaking_journal_persists_runs_four_agents_and_deduplicates(client, seeded):
    team = TeamLLM()
    client.app.dependency_overrides[get_feedback_llm] = lambda: team
    try:
        login(client, "alice-token")
        onboard(client)

        r1 = client.post("/speaking/journal", json=_payload("sess-unique-1"))
        assert r1.status_code == 200, r1.text
        created = r1.json()
        assert created["client_session_id"] == "sess-unique-1"
        assert created["mode"] == "quest"
        assert created["learner_turns"] == 3

        wait_for_pending_jobs()

        # Re-submitting the same client_session_id must return the same entry without duplicating or re-running agents.
        r_dup = client.post("/speaking/journal", json=_payload("sess-unique-1"))
        assert r_dup.status_code == 200
        assert r_dup.json()["id"] == created["id"]
        assert len(team.calls) == 3  # analyst, quest, practice ran only once

        fetched = client.get(f"/speaking/journal/{created['id']}")
        assert fetched.status_code == 200
        body = fetched.json()
        assert body["status"] == "completed"
        assert body["feedback"]["available"] is True
        assert body["feedback"]["summary"]["quest_completed"] is True
        assert set(body["agent_states"]["state"].keys()) == {"analyst", "quest", "practice", "coach"}
        assert all(v == "done" for v in body["agent_states"]["state"].values())

        listed = client.get("/speaking/journal")
        assert listed.status_code == 200
        assert listed.json()["total"] == 1
        assert listed.json()["items"][0]["id"] == created["id"]
    finally:
        client.app.dependency_overrides.clear()


def test_speaking_journal_isolates_entries_between_users(client, seeded):
    client.app.dependency_overrides[get_feedback_llm] = lambda: None
    try:
        login(client, "alice-token")
        onboard(client)
        r = client.post("/speaking/journal", json=_payload("alice-sess-1"))
        assert r.status_code == 200
        entry_id = r.json()["id"]

        login(client, "bob-token")
        onboard(client, "bob-token")
        bob_list = client.get("/speaking/journal")
        assert bob_list.status_code == 200
        assert bob_list.json() == {"items": [], "total": 0}
        assert client.get(f"/speaking/journal/{entry_id}").status_code == 404
    finally:
        client.app.dependency_overrides.clear()


def test_speaking_journal_handles_no_speech_and_model_failure_gracefully(client, seeded):
    failing_llm = TeamLLM(errors={"analyst": FeedbackUnavailable("down"), "quest": FeedbackUnavailable("down")})
    client.app.dependency_overrides[get_feedback_llm] = lambda: failing_llm
    try:
        login(client, "alice-token")
        onboard(client)

        no_speech = client.post(
            "/speaking/journal",
            json=_payload("sess-silent", turns=[{"speaker": "tutor", "text": "Hallo!"}], quest=None),
        )
        assert no_speech.status_code == 200
        silent = no_speech.json()
        assert silent["status"] == "completed"
        assert silent["learner_turns"] == 0
        assert silent["feedback"]["available"] is True

        failed_resp = client.post("/speaking/journal", json=_payload("sess-fail"))
        assert failed_resp.status_code == 200
        entry_id = failed_resp.json()["id"]
        wait_for_pending_jobs()

        # Wait briefly for SQLite commit visibility if needed
        for _ in range(5):
            cur = client.get(f"/speaking/journal/{entry_id}").json()
            if cur["status"] in ("completed", "failed"):
                break
            time.sleep(0.05)
        assert cur["status"] == "failed"
        assert cur["feedback"]["available"] is False
        assert cur["error_message"] == "Detailed review could not be generated."
    finally:
        client.app.dependency_overrides.clear()


def test_speaking_journal_recovers_stale_entries_and_supports_idempotent_retry(client, seeded, session_factory):
    failing_llm = TeamLLM(errors={"analyst": FeedbackUnavailable("down"), "quest": FeedbackUnavailable("down")})
    client.app.dependency_overrides[get_feedback_llm] = lambda: failing_llm
    try:
        login(client, "alice-token")
        onboard(client)

        res = client.post("/speaking/journal", json=_payload("sess-stale-retry"))
        assert res.status_code == 200
        entry_id = res.json()["id"]
        wait_for_pending_jobs()

        # Simulate an interrupted worker left in `processing` before a restart 10 minutes ago.
        with session_factory() as db:
            row = db.get(SpeakingJournalEntry, uuid.UUID(entry_id))
            row.status = "processing"
            row.error_message = None
            row.updated_at = datetime.now(timezone.utc) - timedelta(minutes=10)
            db.commit()

        # Reading the journal detects the stale orphaned entry and transitions it to `failed`.
        fetched = client.get(f"/speaking/journal/{entry_id}")
        assert fetched.status_code == 200
        assert fetched.json()["status"] == "failed"

        # Another user cannot retry Alice's entry.
        login(client, "bob-token")
        onboard(client, "bob-token")
        assert client.post(f"/speaking/journal/{entry_id}/retry").status_code == 404

        # Switch back to Alice with a healthy LLM and retry cleanly.
        login(client, "alice-token")
        healthy = TeamLLM()
        client.app.dependency_overrides[get_feedback_llm] = lambda: healthy
        retry_res = client.post(f"/speaking/journal/{entry_id}/retry")
        assert retry_res.status_code == 200
        wait_for_pending_jobs()

        completed = client.get(f"/speaking/journal/{entry_id}").json()
        assert completed["status"] == "completed"
        assert completed["feedback"]["available"] is True
        assert len(healthy.calls) == 3

        # Retrying an already completed entry must be idempotent and never consume quota again.
        noop = client.post(f"/speaking/journal/{entry_id}/retry")
        assert noop.status_code == 200
        assert len(healthy.calls) == 3

        shutdown_journal_workers(timeout_seconds=1.0)
        clear_shutdown_signal()
    finally:
        clear_shutdown_signal()
        client.app.dependency_overrides.clear()
