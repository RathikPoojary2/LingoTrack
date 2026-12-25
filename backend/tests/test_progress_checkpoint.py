"""Cross-device lesson checkpoint sync tests (MOCKED Google, in-memory SQLite; never touches Neon)."""
import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from app.models.course import Course, Section, Unit
from app.models.progress import ChallengeAttempt, QuestionAnswer, UnitProgress
from app.models.question import Question
from tests.content_fixtures import client, login, onboard, seeded_all, session_factory, verifier  # noqa: F401
from tests.progress_helpers import challenge_body, correct_answer, new_id, wrong_answer


def _de_unit_id(factory, slug: str) -> str:
    with factory() as db:
        return str(
            db.scalar(
                select(Unit.id)
                .join(Section, Section.id == Unit.section_id)
                .join(Course, Course.id == Section.course_id)
                .where(Course.language_code == "de", Unit.slug == slug)
            )
        )


def _questions_for_unit(factory, unit_id: str, *, challenge: bool):
    uid = uuid.UUID(unit_id)
    with factory() as db:
        qs = list(
            db.scalars(
                select(Question)
                .where(Question.unit_id == uid, Question.is_challenge == challenge, Question.is_published)
                .options(selectinload(Question.options))
                .order_by(Question.sort_order)
            )
        )
        db.expunge_all()
        return qs


def _xp_total(factory) -> int:
    with factory() as db:
        return (db.scalar(select(func.coalesce(func.sum(QuestionAnswer.xp_awarded), 0))) or 0) + (
            db.scalar(select(func.coalesce(func.sum(ChallengeAttempt.xp_awarded), 0))) or 0
        )


def test_checkpoint_requires_auth_and_respects_locks_and_languages(client, seeded_all):
    u_greetings = _de_unit_id(seeded_all, "greetings")
    u_intro = _de_unit_id(seeded_all, "introductions")

    assert client.get(f"/units/{u_greetings}/checkpoint").status_code == 401
    assert client.put(f"/units/{u_greetings}/checkpoint", json={"base_version": 0, "checkpoint": {"step": "vocab"}}).status_code == 401

    onboard(client, "alice-token", unlock_all=False)
    # Unit 2 is locked for a brand-new learner.
    assert client.get(f"/units/{u_intro}/checkpoint").status_code == 403
    assert client.put(f"/units/{u_intro}/checkpoint", json={"base_version": 0, "checkpoint": {"step": "vocab"}}).status_code == 403

    # Unit from another language is hidden (404).
    with seeded_all() as db:
        other = db.scalar(
            select(Unit.id)
            .join(Section, Section.id == Unit.section_id)
            .join(Course, Course.id == Section.course_id)
            .where(Course.language_code == "es")
        )
    assert other is not None
    assert client.get(f"/units/{other}/checkpoint").status_code == 404


def test_checkpoint_save_get_conflict_and_restart_sync(client, seeded_all):
    onboard(client, "alice-token", unlock_all=False)
    u1 = _de_unit_id(seeded_all, "greetings")
    practice_qs = _questions_for_unit(seeded_all, u1, challenge=False)
    challenge_qs = _questions_for_unit(seeded_all, u1, challenge=True)

    # Putting before starting unit returns 409; GET returns empty v0.
    r0 = client.get(f"/units/{u1}/checkpoint")
    assert r0.status_code == 200
    assert r0.json()["version"] == 0
    assert r0.json()["checkpoint"] is None
    assert client.put(f"/units/{u1}/checkpoint", json={"base_version": 0, "checkpoint": {"step": "vocab"}}).status_code == 409

    assert client.post(f"/units/{u1}/start").status_code == 200
    sub_id = new_id()
    ans_res = client.post(
        f"/questions/{practice_qs[0].id}/answer",
        json={"submission_id": sub_id, "answer": correct_answer(practice_qs[0])},
    )
    assert ans_res.status_code == 200

    # Save practice + challenge draft checkpoint from Device A.
    save1 = client.put(
        f"/units/{u1}/checkpoint",
        json={
            "base_version": 0,
            "checkpoint": {
                "step": "challenge",
                "vocab_index": 2,
                "speak_started": True,
                "speak_index": 1,
                "practice": {
                    "index": 0,
                    "xp": 10,
                    "correct_ids": [str(practice_qs[0].id)],
                    "eliminated_by_question": {},
                    "last_submission_id": sub_id,
                },
                "practice_summary": {"total": len(practice_qs), "correct": 1, "xp": 10},
                "challenge": {
                    "started": True,
                    "index": 0,
                    "answers": {str(challenge_qs[0].id): wrong_answer(challenge_qs[0])},
                },
            },
        },
    )
    assert save1.status_code == 200, save1.text
    d1 = save1.json()
    assert d1["applied"] is True and d1["conflict"] is False
    assert d1["version"] == 1
    assert d1["checkpoint"]["step"] == "challenge"
    assert d1["checkpoint"]["practice"]["feedback"]["submission_id"] == sub_id
    assert d1["checkpoint"]["practice"]["feedback"]["result"]["result"] == "correct"

    # Stale Device B sends base_version=0 -> rejected as conflict and returns authoritative v1.
    stale = client.put(
        f"/units/{u1}/checkpoint",
        json={"base_version": 0, "checkpoint": {"step": "vocab", "vocab_index": 0}},
    )
    assert stale.status_code == 200
    d_stale = stale.json()
    assert d_stale["applied"] is False and d_stale["conflict"] is True
    assert d_stale["version"] == 1
    assert d_stale["checkpoint"]["step"] == "challenge"

    # Same user signed in elsewhere retrieves exact v1 checkpoint via GET.
    fetched = client.get(f"/units/{u1}/checkpoint").json()
    assert fetched["version"] == 1
    assert fetched["checkpoint"]["challenge"]["started"] is True

    # User isolation: Bob sees his own empty v0 checkpoint, not Alice's.
    onboard(client, "bob-token", unlock_all=False)
    bob_get = client.get(f"/units/{u1}/checkpoint").json()
    assert bob_get["version"] == 0 and bob_get["checkpoint"] is None

    # Switch back to Alice and test missing/invalid/negative base_version are rejected (422) without modifying checkpoint.
    login(client, "alice-token")
    assert client.delete(f"/units/{u1}/checkpoint").status_code == 422
    assert client.delete(f"/units/{u1}/checkpoint", params={"base_version": -1}).status_code == 422
    assert client.delete(f"/units/{u1}/checkpoint", params={"base_version": "abc"}).status_code == 422
    still_there = client.get(f"/units/{u1}/checkpoint").json()
    assert still_there["version"] == 1 and still_there["checkpoint"]["step"] == "challenge"

    # Stale DELETE?base_version=0 cannot erase newer v1 checkpoint.
    stale_reset = client.delete(f"/units/{u1}/checkpoint", params={"base_version": 0})
    assert stale_reset.status_code == 200
    assert stale_reset.json()["applied"] is False
    assert stale_reset.json()["conflict"] is True
    assert stale_reset.json()["version"] == 1
    assert stale_reset.json()["checkpoint"]["step"] == "challenge"

    # Matching DELETE?base_version=1 bumps version to 2 and clears checkpoint.
    reset_res = client.delete(f"/units/{u1}/checkpoint", params={"base_version": 1})
    assert reset_res.status_code == 200
    d_reset = reset_res.json()
    assert d_reset["applied"] is True
    assert d_reset["version"] == 2
    assert d_reset["checkpoint"] is None

    # Stale tab still at v1 cannot overwrite the Restart with old progress.
    post_reset_stale = client.put(
        f"/units/{u1}/checkpoint",
        json={"base_version": 1, "checkpoint": {"step": "practice"}},
    )
    assert post_reset_stale.json()["conflict"] is True
    assert post_reset_stale.json()["version"] == 2
    assert post_reset_stale.json()["checkpoint"] is None


def test_checkpoint_security_validation_and_no_bypass_or_xp(client, seeded_all):
    onboard(client, "alice-token", unlock_all=False)
    u1 = _de_unit_id(seeded_all, "greetings")
    practice_qs = _questions_for_unit(seeded_all, u1, challenge=False)
    challenge_qs = _questions_for_unit(seeded_all, u1, challenge=True)
    assert client.post(f"/units/{u1}/start").status_code == 200

    # Bob answers a practice question so we get Bob's valid submission_id.
    onboard(client, "bob-token", unlock_all=False)
    assert client.post(f"/units/{u1}/start").status_code == 200
    bob_sub = new_id()
    assert client.post(
        f"/questions/{practice_qs[0].id}/answer",
        json={"submission_id": bob_sub, "answer": correct_answer(practice_qs[0])},
    ).status_code == 200

    login(client, "alice-token")
    xp_before = _xp_total(seeded_all)

    # Cannot set step='results' via checkpoint.
    assert client.put(f"/units/{u1}/checkpoint", json={"base_version": 0, "checkpoint": {"step": "results"}}).status_code == 422

    # Cannot reference another user's last_submission_id.
    forged_sub = client.put(
        f"/units/{u1}/checkpoint",
        json={
            "base_version": 0,
            "checkpoint": {
                "step": "practice",
                "practice": {"index": 0, "xp": 0, "correct_ids": [], "eliminated_by_question": {}, "last_submission_id": bob_sub},
            },
        },
    )
    assert forged_sub.status_code == 422

    # Cannot inject foreign option IDs into challenge answers.
    forged_opt = client.put(
        f"/units/{u1}/checkpoint",
        json={
            "base_version": 0,
            "checkpoint": {
                "step": "challenge",
                "challenge": {
                    "started": True,
                    "index": 0,
                    "answers": {str(challenge_qs[0].id): {"option_id": str(practice_qs[0].options[0].id)}},
                },
            },
        },
    )
    assert forged_opt.status_code == 422

    # Valid save awards zero XP and does not mark unit completed/passed.
    ok = client.put(
        f"/units/{u1}/checkpoint",
        json={"base_version": 0, "checkpoint": {"step": "challenge", "challenge": {"started": True, "index": 0, "answers": {}}}},
    )
    assert ok.status_code == 200
    assert _xp_total(seeded_all) == xp_before
    with seeded_all() as db:
        row = db.scalar(select(UnitProgress).where(UnitProgress.unit_id == uuid.UUID(u1)).limit(1))
        assert row is not None
        assert db.scalar(select(func.count()).select_from(ChallengeAttempt)) == 0


def test_checkpoint_clears_on_pass_and_resets_cleanly_on_challenge_failure(client, seeded_all):
    onboard(client, "alice-token", unlock_all=False)
    u1 = _de_unit_id(seeded_all, "greetings")
    practice_qs = _questions_for_unit(seeded_all, u1, challenge=False)
    challenge_qs = _questions_for_unit(seeded_all, u1, challenge=True)
    assert client.post(f"/units/{u1}/start").status_code == 200

    p_total = len(practice_qs)
    s1 = client.put(
        f"/units/{u1}/checkpoint",
        json={
            "base_version": 0,
            "checkpoint": {
                "step": "challenge",
                "vocab_index": 1,
                "practice_summary": {"total": p_total, "correct": p_total, "xp": p_total * 10},
                "challenge": {"started": True, "index": 1, "answers": {str(challenge_qs[0].id): wrong_answer(challenge_qs[0])}},
            },
        },
    )
    assert s1.status_code == 200, s1.text
    assert s1.json()["version"] == 1

    # Failed challenge resets draft answers cleanly while keeping step='challenge' and incrementing version -> 2.
    fail_res = client.post(f"/units/{u1}/challenge", json=challenge_body(challenge_qs, correct_count=0))
    assert fail_res.status_code == 200 and fail_res.json()["passed"] is False

    after_fail = client.get(f"/units/{u1}/checkpoint").json()
    assert after_fail["version"] == 2
    assert after_fail["passed"] is False
    assert after_fail["checkpoint"]["step"] == "challenge"
    assert after_fail["checkpoint"]["challenge"] == {"started": False, "index": 0, "answers": {}}
    assert after_fail["checkpoint"]["practice_summary"] == {"total": p_total, "correct": p_total, "xp": p_total * 10}

    # Passing challenge clears checkpoint completely and prevents stale checkpoints from restoring.
    pass_res = client.post(f"/units/{u1}/challenge", json=challenge_body(challenge_qs, correct_count=len(challenge_qs)))
    assert pass_res.status_code == 200 and pass_res.json()["passed"] is True

    after_pass = client.get(f"/units/{u1}/checkpoint").json()
    assert after_pass["version"] == 3
    assert after_pass["passed"] is True
    assert after_pass["checkpoint"] is None

    # Stale client attempting to save pre-completion checkpoint cannot resurrect it on a passed unit.
    stale_after_pass = client.put(
        f"/units/{u1}/checkpoint",
        json={"base_version": 2, "checkpoint": {"step": "vocab"}},
    )
    assert stale_after_pass.status_code == 200
    assert stale_after_pass.json()["applied"] is False
    assert stale_after_pass.json()["conflict"] is True
    assert stale_after_pass.json()["passed"] is True
    assert stale_after_pass.json()["checkpoint"] is None
