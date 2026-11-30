"""Language History: ingestion, language-filtered retrieval, deterministic fact-check, agent workflow, learner and admin APIs.

MOCKED: SQLite + fake Google + a scripted fake LLM. The source texts below are TEST FIXTURES written for these tests; they
are not the project's curated corpus and are never seeded anywhere.
"""
import json
import uuid

import pytest
from sqlalchemy import select

from app.models.history import (
    EPISODE_DRAFT, EPISODE_IN_REVIEW, EPISODE_PUBLISHED, SOURCE_APPROVED, SOURCE_DRAFT, HistoryEpisode,
    HistoryGenerationRun, HistoryProgress, HistorySource,
)
from app.models.progress import UnitProgress
from app.schemas.history import Script, SourceIn
from app.services import history_agents, history_episodes, history_ingest, history_retrieval
from app.services.history_llm import HistoryLLMUnavailable
from app.services.history_retrieval import Passage
from app.services.history_text import build_subtitles, chunk_text
from app.services.history_validation import validate_script
from tests.admin_fixtures import as_admin, as_learner, user_id
from tests.content_fixtures import login, onboard
from tests.auth_fixtures import client, session_factory, verifier  # noqa: F401

DE_TEXT = (
    "Martin Luther completed his translation of the New Testament in 1522 at the Wartburg. "
    "The Luther Bible drew on Saxon chancery language and spread widely through the printing press. "
    "Scholars still debate how much of the standard written language it created."
)
DE_SOURCE = SourceIn(
    language_code="de", era="Early Modern", topic="Luther Bible", document_title="The Luther Bible",
    source_title="Fixture Reference on German", source_url="https://example.org/de/luther", source_type="reference",
    license="test fixture", content_text=DE_TEXT,
)
JA_SOURCE = SourceIn(
    language_code="ja", era="Heian", topic="Luther Bible kana", document_title="Kana in the Heian court",
    source_title="Fixture Reference on Japanese", source_url="https://example.org/ja/kana", source_type="reference",
    license="test fixture",
    content_text="Kana syllabaries developed in the Heian period and were used by court writers in 905 and after.",
)

GOOD_SCRIPT = {
    "title": "The Book That Taught Germany to Read",
    "synopsis": "How one translation helped shape a written German.",
    "scenes": [
        {
            "narration": "In 1522, Martin Luther finished translating the New Testament at the Wartburg. "
                         "His Bible drew on Saxon chancery language.",
            "dramatised": False,
            "claims": [
                {"text": "Luther completed his translation of the New Testament in 1522", "kind": "fact", "refs": ["S1"]},
                {"text": "The Luther Bible drew on Saxon chancery language", "kind": "fact", "refs": ["S1"]},
            ],
        },
        {
            "narration": "Scholars still debate how much of the standard written language it created.",
            "dramatised": False,
            "claims": [
                {"text": "Scholars still debate how much of the standard written language it created",
                 "kind": "interpretation", "refs": ["S1"]},
            ],
        },
    ],
}
BAD_SCRIPT = json.loads(json.dumps(GOOD_SCRIPT))
BAD_SCRIPT["scenes"][0]["claims"][0]["text"] = "Luther completed his translation of the New Testament in 1534"
BAD_SCRIPT["scenes"][0]["narration"] = "In 1534, Martin Luther finished translating the New Testament at the Wartburg."

VISUAL = {"scenes": [
    {"scene_index": 0, "location": "Wartburg study", "period": "1522", "camera": "slow dolly", "lighting": "candlelight",
     "characters": [{"name": "Martin Luther", "appearance_note": "scholar's robe", "reference_note": "Cranach portraits"}],
     "transition": "ink_to_river", "asset_prompt": "A candlelit study at the Wartburg"},
    {"scene_index": 1, "location": "Print workshop", "period": "1520s", "camera": "crane up", "lighting": "window light",
     "characters": [], "transition": "dissolve", "asset_prompt": "A printing workshop"},
]}


class FakeLLM:
    """Scripted stand-in for Gemini: answers by agent role and records every prompt it was given."""

    def __init__(self, scripts, review_supported=True, fail_review=False):
        self.scripts = list(scripts)
        self.review_supported = review_supported
        self.fail_review = fail_review
        self.calls: list[tuple[str, str]] = []
        self.usage = {"calls": 0}

    def generate_json(self, *, system, prompt, temperature=0.3):
        self.usage["calls"] += 1
        self.calls.append((system, prompt))
        if "research notes" in system:
            return {"points": [{"text": "Luther translated the New Testament", "refs": ["S1"]}], "figures": ["Martin Luther"]}
        if "documentary script" in system:
            return self.scripts.pop(0) if len(self.scripts) > 1 else self.scripts[0]
        if "fact-checker" in system:
            if self.fail_review:
                raise HistoryLLMUnavailable("down")
            claims = json.loads(prompt.split("Script claims:\n")[1].split("\nFor each claim")[0])
            return {"verdicts": [{**c, "supported": self.review_supported, "note": ""} for c in claims]}
        if "visual and scene director" in system:
            return VISUAL
        raise AssertionError(system)


def _seed_sources(factory, *sources, approve=True):
    with factory() as db:
        for source in sources:
            row = history_ingest.ingest_source(db, source).source
            if approve:
                row.status = SOURCE_APPROVED
        db.commit()


def _generate(factory, llm, language="de", topic="Luther Bible"):
    with factory() as db:
        episode, run = history_agents.generate_episode(db, llm, language, topic)
        return (episode.id if episode else None), run.id


def _publish(factory, episode_id):
    with factory() as db:
        admin = db.scalar(select(HistorySource.reviewed_by))  # may be None; publish only needs an object with .id
        class _Admin:  # noqa: N801
            id = admin
        history_episodes.publish(db, episode_id, _Admin())


# ---- text helpers ---------------------------------------------------------------------------------------------------------
def test_chunking_never_cuts_sentences_and_subtitles_are_ordered():
    text = " ".join(f"Sentence number {i} is here." for i in range(60))
    chunks = chunk_text(text, target=200)
    assert len(chunks) > 3 and all(c.endswith(".") for c in chunks)
    subtitles, duration = build_subtitles("One short line. And a second line that is a little longer than the first.")
    assert [s["start"] for s in subtitles] == sorted(s["start"] for s in subtitles)
    assert subtitles[0]["end"] <= subtitles[1]["start"] and duration > subtitles[-1]["end"]


# ---- ingestion + retrieval ------------------------------------------------------------------------------------------------
def test_ingest_is_idempotent_and_changed_text_returns_to_draft(session_factory):
    with session_factory() as db:
        assert history_ingest.ingest_source(db, DE_SOURCE).action == "created"
        db.commit()
        again = history_ingest.ingest_source(db, DE_SOURCE)
        assert again.action == "unchanged" and again.source.version == 1
        again.source.status = SOURCE_APPROVED
        db.commit()
        changed = DE_SOURCE.model_copy(update={"content_text": DE_TEXT + " A later edition added a preface."})
        result = history_ingest.ingest_source(db, changed)
        assert result.action == "updated" and result.source.version == 2 and result.source.status == SOURCE_DRAFT
        assert len(result.source.chunks) >= 1


def test_ingest_rejects_non_learning_language(session_factory):
    with session_factory() as db, pytest.raises(history_ingest.IngestError):
        history_ingest.ingest_source(db, DE_SOURCE.model_copy(update={"language_code": "zz"}))


def test_unapproved_sources_are_not_retrievable(session_factory):
    _seed_sources(session_factory, DE_SOURCE, approve=False)
    with session_factory() as db:
        assert history_retrieval.retrieve(db, "de", "Luther Bible") == []


def test_retrieval_never_returns_another_languages_passages(session_factory):
    _seed_sources(session_factory, DE_SOURCE, JA_SOURCE)
    with session_factory() as db:
        # The Japanese fixture deliberately contains the words "Luther Bible" in its topic.
        de = history_retrieval.retrieve(db, "de", "Luther Bible kana Heian")
        ja = history_retrieval.retrieve(db, "ja", "Luther Bible kana Heian")
        assert de and {p.language_code for p in de} == {"de"}
        assert ja and {p.language_code for p in ja} == {"ja"}
        assert history_retrieval.retrieve(db, "fr", "Luther Bible") == []


# ---- deterministic fact-check ---------------------------------------------------------------------------------------------
def _passages(language="de"):
    return {"S1": Passage("c1", "s1", language, DE_TEXT, "Early Modern", "t", "d", "st", "https://x.org", "reference", None, 1.0)}


def _codes(result):
    return {i.code for i in result.issues}


def test_validator_passes_a_grounded_script():
    result = validate_script(Script.model_validate(GOOD_SCRIPT), _passages(), "de")
    assert result.passed, result.issues
    assert all(result.checks.values())


def test_possessive_names_are_checked_by_their_base_name():
    data = json.loads(json.dumps(GOOD_SCRIPT))
    data["scenes"][0]["narration"] = "In 1522, Martin Luther finished the New Testament. Luther's Bible drew on Saxon chancery language."
    data["scenes"][0]["claims"][1]["text"] = "Luther's Bible drew on Saxon chancery language"
    assert validate_script(Script.model_validate(data), _passages(), "de").passed
    data["scenes"][0]["claims"][1]["text"] = "The Gutenberg's Bible drew on Saxon chancery language"
    result = validate_script(Script.model_validate(data), _passages(), "de")
    assert not result.passed and "ungrounded_claim" in _codes(result)  # a name missing from the source still fails


def test_validator_flags_an_ungrounded_date():
    result = validate_script(Script.model_validate(BAD_SCRIPT), _passages(), "de")
    assert not result.passed and {"ungrounded_claim", "ungrounded_number"} <= _codes(result)


def test_validator_flags_missing_and_unknown_citations():
    data = json.loads(json.dumps(GOOD_SCRIPT))
    data["scenes"][0]["claims"][0]["refs"] = []
    data["scenes"][0]["claims"][1]["refs"] = ["S9"]
    result = validate_script(Script.model_validate(data), _passages(), "de")
    assert not result.passed and {"missing_citation", "unknown_citation"} <= _codes(result)


def test_validator_flags_invented_quotations():
    data = json.loads(json.dumps(GOOD_SCRIPT))
    data["scenes"][0]["claims"].append(
        {"text": "Here I stand, I can do no other", "kind": "quotation", "refs": ["S1"]}
    )
    data["scenes"][0]["narration"] += ' He declared "Here I stand, I can do no other" before the court.'
    result = validate_script(Script.model_validate(data), _passages(), "de")
    assert not result.passed and {"invented_quotation", "unsupported_quotation"} <= _codes(result)


def test_dramatised_scene_may_hold_invented_speech_but_only_when_labelled():
    data = json.loads(json.dumps(GOOD_SCRIPT))
    data["scenes"][1]["narration"] = 'In this reconstruction a monk says "the ink never dries in this cold room".'
    data["scenes"][1]["claims"] = [{"text": "A monk speaks in the scriptorium", "kind": "reconstruction", "refs": []}]
    unlabelled = validate_script(Script.model_validate(data), _passages(), "de")
    assert not unlabelled.passed and "unlabelled_reconstruction" in _codes(unlabelled)
    data["scenes"][1]["dramatised"] = True
    assert validate_script(Script.model_validate(data), _passages(), "de").passed


def test_validator_rejects_passages_from_another_language():
    result = validate_script(Script.model_validate(GOOD_SCRIPT), _passages(language="ja"), "de")
    assert not result.passed and "wrong_language_passage" in _codes(result)
    assert result.checks["language_isolation"] is False


# ---- agent workflow -------------------------------------------------------------------------------------------------------
def test_workflow_produces_in_review_episode_with_real_citations(session_factory):
    _seed_sources(session_factory, DE_SOURCE, JA_SOURCE)
    llm = FakeLLM([GOOD_SCRIPT])
    episode_id, run_id = _generate(session_factory, llm)
    with session_factory() as db:
        episode = db.get(HistoryEpisode, episode_id)
        run = db.get(HistoryGenerationRun, run_id)
        assert episode.status == EPISODE_IN_REVIEW and episode.language_code == "de"
        assert run.status == "succeeded" and run.attempts == 1
        assert episode.validation_json["passed"] is True
        assert episode.validation_json["llm_review"]["ran"] is True
        source_chunk_ids = {str(c.id) for s in db.scalars(select(HistorySource).where(HistorySource.language_code == "de")) for c in s.chunks}
        cited = {cid for sc in episode.scenes for cl in sc.claims for cid in cl["chunk_ids"]}
        assert cited and cited <= source_chunk_ids  # real chunk ids of German sources only
        assert all(sc.visual_plan["characters"] == [] or sc.visual_plan["characters"][0]["likeness"] == "reconstruction"
                   for sc in episode.scenes)
        assert episode.scenes[0].transition == "ink_to_river" and episode.runtime_s > 0
    # Retrieval text is fenced as untrusted data in the user prompt, never in the system prompt.
    assert all("<source id=" not in system for system, _ in llm.calls)
    assert any('<source id="S1"' in prompt for _, prompt in llm.calls)


def test_workflow_retries_with_feedback_and_then_passes(session_factory):
    _seed_sources(session_factory, DE_SOURCE)
    llm = FakeLLM([BAD_SCRIPT, GOOD_SCRIPT])
    episode_id, run_id = _generate(session_factory, llm)
    with session_factory() as db:
        assert db.get(HistoryGenerationRun, run_id).attempts == 2
        assert db.get(HistoryEpisode, episode_id).status == EPISODE_IN_REVIEW
    second_prompt = [p for s, p in llm.calls if "documentary script" in s][1]
    assert "ungrounded_claim" in second_prompt  # the validator's findings were fed back to the scriptwriter


def test_workflow_that_never_passes_is_kept_as_a_failed_draft(session_factory):
    _seed_sources(session_factory, DE_SOURCE)
    episode_id, run_id = _generate(session_factory, FakeLLM([BAD_SCRIPT]))
    with session_factory() as db:
        episode, run = db.get(HistoryEpisode, episode_id), db.get(HistoryGenerationRun, run_id)
        assert run.status == "failed" and run.attempts == history_agents.MAX_ATTEMPTS
        assert episode.status == EPISODE_DRAFT and episode.validation_json["passed"] is False
        assert episode.validation_json["llm_review"]["ran"] is False  # the model reviewer is not asked about a failed script


def test_llm_reviewer_can_block_but_never_unblock(session_factory):
    _seed_sources(session_factory, DE_SOURCE)
    episode_id, run_id = _generate(session_factory, FakeLLM([GOOD_SCRIPT], review_supported=False))
    with session_factory() as db:
        assert db.get(HistoryEpisode, episode_id).status == EPISODE_DRAFT
        assert "llm_unsupported_claim" in {i["code"] for i in db.get(HistoryEpisode, episode_id).validation_json["issues"]}


def test_unavailable_reviewer_is_recorded_as_not_run(session_factory):
    _seed_sources(session_factory, DE_SOURCE)
    episode_id, _ = _generate(session_factory, FakeLLM([GOOD_SCRIPT], fail_review=True))
    with session_factory() as db:
        review = db.get(HistoryEpisode, episode_id).validation_json["llm_review"]
        assert review["ran"] is False and review["error"]


def test_workflow_without_approved_sources_fails_cleanly(session_factory):
    _seed_sources(session_factory, JA_SOURCE)  # only Japanese material exists
    episode_id, run_id = _generate(session_factory, FakeLLM([GOOD_SCRIPT]))
    assert episode_id is None
    with session_factory() as db:
        run = db.get(HistoryGenerationRun, run_id)
        assert run.status == "failed" and "no approved sources" in run.error


def test_regeneration_creates_a_new_version(session_factory):
    _seed_sources(session_factory, DE_SOURCE)
    first, _ = _generate(session_factory, FakeLLM([GOOD_SCRIPT]))
    second, _ = _generate(session_factory, FakeLLM([GOOD_SCRIPT]))
    with session_factory() as db:
        assert {db.get(HistoryEpisode, first).version, db.get(HistoryEpisode, second).version} == {1, 2}


# ---- learner API ----------------------------------------------------------------------------------------------------------
def _published_german_episode(factory):
    _seed_sources(factory, DE_SOURCE)
    episode_id, _ = _generate(factory, FakeLLM([GOOD_SCRIPT]))
    _publish(factory, episode_id)
    return episode_id


def test_learner_endpoints_require_login_and_onboarding(client, session_factory):
    assert client.get("/history/episodes").status_code == 401
    login(client, "bob-token")
    assert client.get("/history/episodes").status_code == 403  # signed in but not onboarded


def test_unpublished_episodes_are_invisible_to_learners(client, session_factory):
    _seed_sources(session_factory, DE_SOURCE)
    draft_id, _ = _generate(session_factory, FakeLLM([GOOD_SCRIPT]))  # in_review, not published
    onboard(client, "alice-token", learning="de", unlock_all=False)
    assert client.get("/history/episodes").json()["episodes"] == []
    assert client.get(f"/history/episodes/{draft_id}").status_code == 404


def test_german_learner_gets_german_and_japanese_learner_does_not(client, session_factory):
    episode_id = _published_german_episode(session_factory)
    onboard(client, "alice-token", learning="de", unlock_all=False)
    body = client.get("/history/episodes").json()
    assert body["language"]["code"] == "de" and [e["id"] for e in body["episodes"]] == [str(episode_id)]

    onboard(client, "bob-token", learning="ja", unlock_all=False)
    body = client.get("/history/episodes").json()
    assert body["language"]["code"] == "ja" and body["episodes"] == []  # graceful empty state, no German substitute
    assert client.get(f"/history/episodes/{episode_id}").status_code == 404
    assert client.put(f"/history/episodes/{episode_id}/progress", json={"position_s": 3}).status_code == 404


def test_client_supplied_language_cannot_change_the_subject(client, session_factory):
    episode_id = _published_german_episode(session_factory)
    onboard(client, "bob-token", learning="ja", unlock_all=False)
    for params in ({"language": "de"}, {"language_code": "de"}, {"learning_language_code": "de"}):
        assert client.get("/history/episodes", params=params).json()["episodes"] == []
    assert client.get("/history/episodes", headers={"X-Language": "de"}).json()["language"]["code"] == "ja"


def test_interface_language_does_not_change_the_subject(client, session_factory):
    _published_german_episode(session_factory)
    onboard(client, "alice-token", interface="hi", learning="de", unlock_all=False)
    body = client.get("/history/episodes").json()
    assert body["language"]["code"] == "de"
    assert len(body["episodes"]) == 1 and body["episodes"][0]["narration_language"] == "en"  # falls back to English narration


def test_episode_detail_has_scenes_subtitles_and_citations_and_no_quiz(client, session_factory):
    episode_id = _published_german_episode(session_factory)
    onboard(client, "alice-token", learning="de", unlock_all=False)
    body = client.get(f"/history/episodes/{episode_id}").json()
    assert [s["ord"] for s in body["scenes"]] == [0, 1]
    assert body["scenes"][1]["start_s"] == pytest.approx(body["scenes"][0]["duration_s"])
    assert all(s["subtitles"] and s["subtitles"][0]["text"] for s in body["scenes"])
    cited = {cid for s in body["scenes"] for c in s["claims"] for cid in c["citation_ids"]}
    assert cited == {c["id"] for c in body["citations"]}
    assert body["citations"][0]["source_url"] == "https://example.org/de/luther"
    flat = json.dumps(body).lower()
    assert not any(word in flat for word in ("quiz", "question_id", "answer", "options"))


def test_progress_is_saved_restored_isolated_and_does_not_touch_learning_metrics(client, session_factory):
    episode_id = _published_german_episode(session_factory)
    onboard(client, "alice-token", learning="de", unlock_all=False)
    path = f"/history/episodes/{episode_id}/progress"
    assert client.put(path, json={"position_s": 12.5}).status_code == 200
    library = client.get("/history/episodes").json()
    assert library["continue_watching"] == str(episode_id)
    assert library["episodes"][0]["progress"]["position_s"] == 12.5
    assert client.get(f"/history/episodes/{episode_id}").json()["progress"]["position_s"] == 12.5

    assert client.put(path, json={"position_s": 9999}).status_code == 422
    assert client.put(path, json={"position_s": -1}).status_code == 422

    runtime = client.get(f"/history/episodes/{episode_id}").json()["runtime_s"]
    assert client.put(path, json={"position_s": runtime, "completed": True}).json()["completed"] is True
    again = client.put(path, json={"position_s": 5}).json()
    assert again["completed"] is True  # finishing is sticky

    with session_factory() as db:
        assert db.scalar(select(UnitProgress.user_id)) is None  # no lesson progress was created
        assert db.scalars(select(HistoryProgress)).all()[0].language_code == "de"

    # Another learner's progress is separate.
    onboard(client, "bob-token", learning="de", unlock_all=False)
    assert client.get("/history/episodes").json()["episodes"][0]["progress"] is None


def test_continue_watching_clears_once_completed(client, session_factory):
    episode_id = _published_german_episode(session_factory)
    onboard(client, "alice-token", learning="de", unlock_all=False)
    path = f"/history/episodes/{episode_id}/progress"
    client.put(path, json={"position_s": 10})
    assert client.get("/history/episodes").json()["continue_watching"] == str(episode_id)
    client.put(path, json={"position_s": 0, "completed": True})
    assert client.get("/history/episodes").json()["continue_watching"] is None


# ---- admin API + editorial workflow --------------------------------------------------------------------------------------
def test_admin_history_routes_reject_learners_and_anonymous(client, session_factory):
    for method, path in (("get", "/admin/history/sources"), ("get", "/admin/history/episodes"), ("get", "/admin/history/runs"),
                         ("post", f"/admin/history/episodes/{uuid.uuid4()}/publish")):
        assert getattr(client, method)(path).status_code == 401
    as_learner(client, "bob-token")
    for method, path in (("get", "/admin/history/sources"), ("get", "/admin/history/episodes"), ("get", "/admin/history/runs"),
                         ("post", f"/admin/history/episodes/{uuid.uuid4()}/publish"),
                         ("post", "/admin/history/retrieval-preview")):
        assert getattr(client, method)(path).status_code == 403, path


def test_admin_ingest_review_preview_and_publish_flow(client, session_factory):
    as_admin(client, session_factory)
    created = client.post("/admin/history/sources", json=DE_SOURCE.model_dump())
    assert created.status_code == 201 and created.json()["action"] == "created"
    source = created.json()["source"]
    assert source["status"] == "draft" and source["chunk_count"] >= 1
    assert client.post("/admin/history/sources", json=DE_SOURCE.model_dump()).json()["action"] == "unchanged"

    preview = {"language_code": "de", "query": "Luther Bible"}
    assert client.post("/admin/history/retrieval-preview", json=preview).json() == []  # drafts are not retrievable
    reviewed = client.post(f"/admin/history/sources/{source['id']}/review", json={"status": "approved"})
    assert reviewed.json()["status"] == "approved"
    hits = client.post("/admin/history/retrieval-preview", json=preview).json()
    assert hits and {h["language_code"] for h in hits} == {"de"}
    assert client.post("/admin/history/retrieval-preview", json={**preview, "language_code": "ja"}).json() == []

    episode_id, _ = _generate(session_factory, FakeLLM([GOOD_SCRIPT]))
    detail = client.get(f"/admin/history/episodes/{episode_id}").json()
    assert detail["status"] == "in_review" and detail["validation"]["passed"] is True and detail["citations"]

    published = client.post(f"/admin/history/episodes/{episode_id}/publish")
    assert published.status_code == 200 and published.json()["status"] == "published"
    assert client.post(f"/admin/history/episodes/{episode_id}/publish").status_code == 200  # idempotent
    assert client.post(f"/admin/history/episodes/{episode_id}/unpublish").json()["status"] == "unpublished"
    assert client.post(f"/admin/history/episodes/{episode_id}/reject").status_code == 409
    runs = client.get("/admin/history/runs").json()
    assert runs and runs[0]["status"] == "succeeded"


def test_failed_validation_cannot_be_published(client, session_factory):
    _seed_sources(session_factory, DE_SOURCE)
    episode_id, _ = _generate(session_factory, FakeLLM([BAD_SCRIPT]))  # stored as a failed draft
    as_admin(client, session_factory)
    assert client.post(f"/admin/history/episodes/{episode_id}/publish").status_code == 409
    assert client.get(f"/admin/history/episodes/{episode_id}").json()["validation"]["passed"] is False
    # Even forcing it into review by hand does not bypass the recorded validation result.
    with session_factory() as db:
        db.get(HistoryEpisode, episode_id).status = EPISODE_IN_REVIEW
        db.commit()
    assert client.post(f"/admin/history/episodes/{episode_id}/publish").status_code == 409


def test_publish_is_blocked_when_a_cited_source_is_no_longer_approved(client, session_factory):
    _seed_sources(session_factory, DE_SOURCE)
    episode_id, _ = _generate(session_factory, FakeLLM([GOOD_SCRIPT]))
    with session_factory() as db:
        db.scalar(select(HistorySource)).status = "rejected"
        db.commit()
    as_admin(client, session_factory)
    assert client.post(f"/admin/history/episodes/{episode_id}/publish").status_code == 409


def test_publishing_a_new_version_replaces_the_old_one(client, session_factory):
    _seed_sources(session_factory, DE_SOURCE)
    first, _ = _generate(session_factory, FakeLLM([GOOD_SCRIPT]))
    second, _ = _generate(session_factory, FakeLLM([GOOD_SCRIPT]))
    _publish(session_factory, first)
    _publish(session_factory, second)
    with session_factory() as db:
        assert db.get(HistoryEpisode, first).status == "unpublished"
        assert db.get(HistoryEpisode, second).status == EPISODE_PUBLISHED
    onboard(client, "alice-token", learning="de", unlock_all=False)
    assert [e["id"] for e in client.get("/history/episodes").json()["episodes"]] == [str(second)]


# ---- operator CLI ---------------------------------------------------------------------------------------------------------
def test_cli_dry_run_validates_without_writing(tmp_path, session_factory):
    from app.cli_history import load_sources, run_ingest

    path = tmp_path / "sources.json"
    path.write_text(json.dumps([DE_SOURCE.model_dump()]), encoding="utf-8")
    sources = load_sources(path)
    assert run_ingest(None, sources, apply=False)[0].startswith("would ingest")
    with session_factory() as db:
        assert db.scalar(select(HistorySource.id)) is None
        assert run_ingest(db, sources, apply=True)[0].startswith("created")
        assert db.scalar(select(HistorySource.status)) == SOURCE_DRAFT  # ingestion never approves


def test_cli_rejects_malformed_source_files(tmp_path):
    from app.cli_history import CliError, load_sources

    path = tmp_path / "bad.json"
    path.write_text(json.dumps([{"language_code": "de"}]), encoding="utf-8")
    with pytest.raises(CliError):
        load_sources(path)
