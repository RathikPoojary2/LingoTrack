"""Feature 05 API tests: locking, scoring, retakes, answer evaluation/validation, idempotency, vocabulary, progress.

Written by an independent tester against .claude/spec/feature-05-spec.md section 13.
MOCKED: in-memory SQLite (foreign keys enforced) and a fake Google verifier. This is NOT a PostgreSQL / Neon /
real-Google verification; JSONB, FOR UPDATE locking and real concurrency cannot be exercised here.
"""
import uuid

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from app.models.course import Course, Section, Unit
from app.models.progress import ChallengeAttempt, QuestionAnswer, UnitProgress, UserVocabulary
from app.models.question import Question
from app.models.vocabulary import Vocabulary, VocabularyTranslation
from tests.content_fixtures import client, login, onboard, seeded, session_factory, verifier  # noqa: F401
from tests.progress_helpers import challenge_body, correct_answer, new_id, questions_of, unit_id_of, wrong_answer

NEW_TABLES = (UnitProgress, ChallengeAttempt, QuestionAnswer, UserVocabulary)
ITEM_KEYS = {
    "unit_id", "slug", "title", "section_id", "section_title", "status", "is_locked", "passed", "attempts_count",
    "last_score", "challenge_question_count",
}


# --- helpers -----------------------------------------------------------------------------------------------

def count(factory, model) -> int:
    with factory() as db:
        return db.scalar(select(func.count()).select_from(model))


def counts(factory) -> dict:
    return {m.__tablename__: count(factory, m) for m in NEW_TABLES}


def xp_total(factory) -> int:
    with factory() as db:
        return (db.scalar(select(func.coalesce(func.sum(QuestionAnswer.xp_awarded), 0))) or 0) + (
            db.scalar(select(func.coalesce(func.sum(ChallengeAttempt.xp_awarded), 0))) or 0
        )


def mutate(factory, fn):
    with factory() as db:
        fn(db)
        db.commit()


def unit_row(db, slug) -> Unit:
    return db.scalar(select(Unit).where(Unit.slug == slug))


def set_threshold(factory, slug, percent):
    mutate(factory, lambda db: setattr(unit_row(db, slug), "pass_threshold_percent", percent))


def remove_challenge(factory, slug):
    """Unpublish every challenge question of the unit so challenge_question_count becomes 0."""
    def run(db):
        for q in db.scalars(select(Question).where(Question.unit_id == unit_row(db, slug).id, Question.is_challenge)):
            q.is_published = False
    mutate(factory, run)


def keep_challenge(factory, slug, keep):
    """Leave only the first `keep` published challenge questions published."""
    def run(db):
        qs = list(db.scalars(
            select(Question).where(Question.unit_id == unit_row(db, slug).id, Question.is_challenge, Question.is_published)
            .order_by(Question.sort_order)
        ))
        for q in qs[keep:]:
            q.is_published = False
    mutate(factory, run)


def progress_units(client) -> dict:
    return {u["slug"]: u for u in client.get("/progress").json()["courses"][0]["units"]}


def start(client, factory, slug):
    return client.post(f"/units/{unit_id_of(factory, slug)}/start")


def challenge(client, factory, slug, correct_count=None, attempt_id=None):
    qs = questions_of(factory, slug, challenge=True)
    return client.post(
        f"/units/{unit_id_of(factory, slug)}/challenge",
        json=challenge_body(qs, correct_count=correct_count, attempt_id=attempt_id),
    )


def pass_unit(client, factory, slug):
    assert start(client, factory, slug).status_code == 200
    response = challenge(client, factory, slug)
    assert response.status_code == 200 and response.json()["passed"] is True, response.text
    return response.json()


def my_id(client) -> uuid.UUID:
    return uuid.UUID(client.get("/auth/me").json()["id"])


def load_question(factory, question_id) -> Question:
    with factory() as db:
        q = db.scalar(select(Question).where(Question.id == question_id).options(selectinload(Question.options)))
        db.expunge_all()
        return q


@pytest.fixture
def learner(client, seeded):
    """A brand-new learner (German, English interface) with nothing unlocked beyond the first unit."""
    onboard(client, unlock_all=False)
    return client


@pytest.fixture
def veteran(client, seeded):
    """A learner with a started + passed progress row for every unit (content tests can reach everything)."""
    onboard(client, unlock_all=True)
    return client


# =====================================================================================================
# (1) Locking
# =====================================================================================================

def test_first_unit_is_available_and_fully_usable_for_a_new_learner(learner, seeded):
    first = unit_id_of(seeded, "greetings")
    assert progress_units(learner)["greetings"]["status"] == "available"
    assert learner.get(f"/units/{first}").status_code == 200
    assert learner.get(f"/units/{first}/questions").status_code == 200
    assert learner.post(f"/units/{first}/start").status_code == 200


def test_later_units_stay_locked_until_the_previous_unit_passes(learner, seeded):
    states = {s: u["status"] for s, u in progress_units(learner).items()}
    assert states == {"greetings": "available", "introductions": "locked", "people-and-family": "locked"}
    start(learner, seeded, "greetings")  # starting alone does not unlock anything
    states = {s: u["status"] for s, u in progress_units(learner).items()}
    assert states == {"greetings": "in_progress", "introductions": "locked", "people-and-family": "locked"}


def test_failed_attempt_keeps_the_next_unit_locked_and_the_unit_open(learner, seeded):
    start(learner, seeded, "greetings")
    response = challenge(learner, seeded, "greetings", correct_count=3)
    assert response.json()["passed"] is False and response.json()["next_unit"] is None
    units = progress_units(learner)
    assert units["greetings"]["status"] == "in_progress" and units["greetings"]["passed"] is False
    assert units["introductions"]["status"] == "locked"
    assert learner.post(f"/units/{unit_id_of(seeded, 'introductions')}/start").status_code == 403


def test_passing_unlocks_exactly_the_next_unit(learner, seeded):
    pass_unit(learner, seeded, "greetings")
    units = progress_units(learner)
    assert units["greetings"]["status"] == "completed"
    assert units["introductions"]["status"] == "available" and units["introductions"]["is_locked"] is False
    assert units["people-and-family"]["status"] == "locked" and units["people-and-family"]["is_locked"] is True
    assert learner.post(f"/units/{unit_id_of(seeded, 'people-and-family')}/start").status_code == 403


def test_locked_unit_gives_403_unit_locked_on_every_unit_endpoint(learner, seeded):
    locked = unit_id_of(seeded, "introductions")
    practice = questions_of(seeded, "introductions", challenge=False)[0]
    challenge_qs = questions_of(seeded, "introductions", challenge=True)
    calls = {
        "GET unit": learner.get(f"/units/{locked}"),
        "GET questions": learner.get(f"/units/{locked}/questions"),
        "GET questions challenge": learner.get(f"/units/{locked}/questions?challenge=true"),
        "start": learner.post(f"/units/{locked}/start"),
        "answer": learner.post(f"/questions/{practice.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(practice)}),
        "challenge": learner.post(f"/units/{locked}/challenge", json=challenge_body(challenge_qs)),
        "complete": learner.post(f"/units/{locked}/complete"),
    }
    for name, response in calls.items():
        assert response.status_code == 403, (name, response.status_code, response.text)
        assert response.json() == {"detail": "Unit locked"}, name
    assert counts(seeded) == {t.__tablename__: 0 for t in NEW_TABLES}


def _move_unit_to_new_section(factory, slug, sort_order, published=True):
    def run(db):
        unit = unit_row(db, slug)
        old = db.get(Section, unit.section_id)
        section = Section(course_id=old.course_id, slug=f"extra-{slug}", title=f"Section for {slug}",
                          sort_order=sort_order, is_published=published)
        db.add(section)
        db.flush()
        unit.section_id = section.id
    mutate(factory, run)


def test_section_boundary_follows_the_same_unlock_rule(learner, seeded):
    _move_unit_to_new_section(seeded, "introductions", 2)
    _move_unit_to_new_section(seeded, "people-and-family", 3)
    units = progress_units(learner)
    assert [u["section_title"] for u in units.values()][1:] == ["Section for introductions", "Section for people-and-family"]
    assert [u["status"] for u in units.values()] == ["available", "locked", "locked"]
    pass_unit(learner, seeded, "greetings")  # crossing into the next section
    assert [u["status"] for u in progress_units(learner).values()] == ["completed", "available", "locked"]
    pass_unit(learner, seeded, "introductions")
    assert [u["status"] for u in progress_units(learner).values()] == ["completed", "completed", "available"]


def test_unpublished_unit_in_the_chain_is_skipped_when_unlocking(learner, seeded):
    mutate(seeded, lambda db: setattr(unit_row(db, "introductions"), "is_published", False))
    assert list(progress_units(learner)) == ["greetings", "people-and-family"]
    pass_unit(learner, seeded, "greetings")
    assert progress_units(learner)["people-and-family"]["status"] == "available"


def test_unpublished_section_in_the_chain_is_skipped_when_unlocking(learner, seeded):
    _move_unit_to_new_section(seeded, "introductions", 2, published=False)
    assert list(progress_units(learner)) == ["greetings", "people-and-family"]
    pass_unit(learner, seeded, "greetings")
    assert progress_units(learner)["people-and-family"]["status"] == "available"


def test_course_and_section_endpoints_show_lock_state_and_all_four_statuses_occur(learner, seeded):
    course_id = learner.get("/courses").json()[0]["id"]
    seen = set()

    def snapshot():
        expected = {s: (u["status"], u["is_locked"]) for s, u in progress_units(learner).items()}
        course = learner.get(f"/courses/{course_id}").json()
        from_course = {u["slug"]: (u["status"], u["is_locked"]) for s in course["sections"] for u in s["units"]}
        sections = learner.get("/sections").json()
        from_sections = {u["slug"]: (u["status"], u["is_locked"]) for s in sections for u in s["units"]}
        section_id = sections[0]["id"]
        from_one = {u["slug"]: (u["status"], u["is_locked"]) for u in learner.get(f"/sections/{section_id}").json()["units"]}
        filtered = learner.get(f"/sections?course_id={course_id}").json()
        from_filtered = {u["slug"]: (u["status"], u["is_locked"]) for s in filtered for u in s["units"]}
        assert from_course == from_sections == from_one == from_filtered == expected
        for status, locked in expected.values():
            assert locked is (status == "locked")
            seen.add(status)

    snapshot()                                  # available, locked, locked
    pass_unit(learner, seeded, "greetings")
    snapshot()                                  # completed, available, locked
    start(learner, seeded, "introductions")
    snapshot()                                  # completed, in_progress, locked
    assert seen == {"locked", "available", "in_progress", "completed"}
    assert learner.get("/courses").status_code == 200


def test_unit_summary_and_detail_keep_their_old_fields_and_add_is_locked_and_status(learner, seeded):
    first = unit_id_of(seeded, "greetings")
    detail = learner.get(f"/units/{first}").json()
    assert {"id", "slug", "title", "goal", "illustration_ref", "sort_order", "is_locked", "status", "section_id", "intro",
            "pass_threshold_percent", "challenge_question_count", "vocabulary", "sentences"} <= set(detail)
    assert detail["is_locked"] is False and detail["status"] == "available"
    start(learner, seeded, "greetings")
    assert learner.get(f"/units/{first}").json()["status"] == "in_progress"


# =====================================================================================================
# (2) Exact pass boundary and threshold snapshot
# =====================================================================================================

@pytest.mark.parametrize(
    "threshold,correct,expected",
    [(70, 5, True), (70, 4, True), (70, 3, False), (70, 0, False),
     (80, 4, True), (80, 3, False),
     (60, 3, True), (60, 2, False),
     (100, 5, True), (100, 4, False),
     (1, 1, True), (1, 0, False)],
)
def test_pass_boundary_with_five_challenge_questions(learner, seeded, threshold, correct, expected):
    set_threshold(seeded, "greetings", threshold)
    start(learner, seeded, "greetings")
    response = challenge(learner, seeded, "greetings", correct_count=correct)
    body = response.json()
    assert response.status_code == 200, response.text
    assert body["passed"] is expected
    assert (body["correct_count"], body["total_count"], body["percent"]) == (correct, 5, correct * 20)
    assert body["pass_threshold_percent"] == threshold
    assert body["xp_awarded"] == (50 if expected else 0)
    assert (body["next_unit"] is not None) is expected
    units = progress_units(learner)
    assert units["greetings"]["status"] == ("completed" if expected else "in_progress")
    assert units["introductions"]["status"] == ("available" if expected else "locked")


@pytest.mark.parametrize("correct,percent", [(0, 0), (1, 33), (2, 67), (3, 100)])
def test_displayed_percent_is_rounded_half_up_with_three_questions(learner, seeded, correct, percent):
    keep_challenge(seeded, "greetings", 3)
    start(learner, seeded, "greetings")
    body = challenge(learner, seeded, "greetings", correct_count=correct).json()
    assert body["total_count"] == 3 and body["percent"] == percent
    assert progress_units(learner)["greetings"]["last_score"] == {"correct": correct, "total": 3, "percent": percent}


@pytest.mark.parametrize("threshold,passes", [(66, True), (67, False), (70, False)])
def test_rounded_display_never_decides_the_pass_two_of_three(learner, seeded, threshold, passes):
    keep_challenge(seeded, "greetings", 3)
    set_threshold(seeded, "greetings", threshold)
    start(learner, seeded, "greetings")
    body = challenge(learner, seeded, "greetings", correct_count=2).json()
    assert body["percent"] == 67  # displayed value
    assert body["passed"] is passes  # 200 >= threshold*3 decides, not the rounded 67


def test_raising_the_threshold_never_revokes_an_existing_pass_or_unlock(learner, seeded):
    first_attempt = new_id()
    body = pass_unit_with_key(learner, seeded, "greetings", first_attempt, correct=4)
    assert body["pass_threshold_percent"] == 70
    set_threshold(seeded, "greetings", 100)
    units = progress_units(learner)
    assert units["greetings"]["passed"] is True and units["greetings"]["status"] == "completed"
    assert units["introductions"]["status"] == "available"
    assert learner.post(f"/units/{unit_id_of(seeded, 'introductions')}/start").status_code == 200
    assert learner.get(f"/units/{unit_id_of(seeded, 'greetings')}").json()["pass_threshold_percent"] == 100
    # The stored first attempt keeps its own snapshot when replayed.
    replay = challenge(learner, seeded, "greetings", correct_count=4, attempt_id=first_attempt)
    assert replay.status_code == 200 and replay.json()["passed"] is True and replay.json()["pass_threshold_percent"] == 70
    # A new 4/5 attempt now fails under 100 but the pass and the unlock stay.
    new = challenge(learner, seeded, "greetings", correct_count=4).json()
    assert new["passed"] is False and new["pass_threshold_percent"] == 100 and new["attempt_number"] == 2
    units = progress_units(learner)
    assert units["greetings"]["passed"] is True and units["greetings"]["status"] == "completed"
    assert units["introductions"]["status"] in {"available", "in_progress"}


def pass_unit_with_key(client, factory, slug, attempt_id, correct):
    start(client, factory, slug)
    response = challenge(client, factory, slug, correct_count=correct, attempt_id=attempt_id)
    assert response.status_code == 200, response.text
    return response.json()


def test_lowering_the_threshold_does_not_retroactively_pass_a_failed_attempt(learner, seeded):
    attempt = new_id()
    failed = pass_unit_with_key(learner, seeded, "greetings", attempt, correct=3)
    assert failed["passed"] is False
    set_threshold(seeded, "greetings", 60)
    units = progress_units(learner)
    assert units["greetings"]["passed"] is False and units["introductions"]["status"] == "locked"
    replay = challenge(learner, seeded, "greetings", correct_count=3, attempt_id=attempt).json()
    assert replay["passed"] is False and replay["pass_threshold_percent"] == 70
    again = challenge(learner, seeded, "greetings", correct_count=3).json()
    assert again["passed"] is True and again["pass_threshold_percent"] == 60  # a NEW attempt uses the new threshold


# =====================================================================================================
# (3) Retakes
# =====================================================================================================

def test_retakes_are_unlimited_numbered_and_update_the_last_score(learner, seeded):
    start(learner, seeded, "greetings")
    plan = [(2, False, 0), (1, False, 0), (5, True, 50), (0, False, 0), (4, True, 0)]
    for number, (correct, passed, xp) in enumerate(plan, 1):
        body = challenge(learner, seeded, "greetings", correct_count=correct).json()
        assert body["attempt_number"] == number
        assert body["passed"] is passed and body["xp_awarded"] == xp, (number, body)
        unit = progress_units(learner)["greetings"]
        assert unit["attempts_count"] == number
        assert unit["last_score"] == {"correct": correct, "total": 5, "percent": correct * 20}
        assert unit["passed"] is (number >= 3)  # permanent from the 3rd attempt on, even after the 0/5 retake
    assert xp_total(seeded) == 50
    with seeded() as db:
        assert sorted(db.scalars(select(ChallengeAttempt.attempt_number))) == [1, 2, 3, 4, 5]
        assert db.scalar(select(func.count()).select_from(QuestionAnswer)) == 25
        per_question = db.execute(
            select(QuestionAnswer.question_id, func.max(QuestionAnswer.attempt_number)).group_by(QuestionAnswer.question_id)
        ).all()
        assert {n for _, n in per_question} == {5}


def test_failed_retake_after_a_pass_keeps_passed_status_and_the_unlock(learner, seeded):
    pass_unit(learner, seeded, "greetings")
    retake = challenge(learner, seeded, "greetings", correct_count=1).json()
    assert retake["passed"] is False and retake["xp_awarded"] == 0
    units = progress_units(learner)
    assert units["greetings"]["passed"] is True and units["greetings"]["status"] == "completed"
    assert units["greetings"]["last_score"]["correct"] == 1
    assert units["introductions"]["status"] == "available"
    assert learner.post(f"/units/{unit_id_of(seeded, 'introductions')}/start").status_code == 200


def test_practice_still_works_after_the_unit_is_passed(learner, seeded):
    pass_unit(learner, seeded, "greetings")
    q = questions_of(seeded, "greetings", challenge=False)[0]
    response = learner.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)})
    assert response.status_code == 200 and response.json()["xp_awarded"] == 10


# =====================================================================================================
# (4) Units without a challenge
# =====================================================================================================

def test_unit_without_challenge_is_completed_without_a_score_and_unlocks_the_next(learner, seeded):
    remove_challenge(seeded, "greetings")
    first = unit_id_of(seeded, "greetings")
    started = learner.post(f"/units/{first}/start").json()
    assert started["challenge_question_count"] == 0 and started["status"] == "in_progress" and started["last_score"] is None
    done = learner.post(f"/units/{first}/complete")
    assert done.status_code == 200
    item = done.json()
    assert set(item) == ITEM_KEYS
    assert item["status"] == "completed" and item["passed"] is True
    assert item["last_score"] is None and item["attempts_count"] == 0  # never a scored 0% attempt
    assert progress_units(learner)["introductions"]["status"] == "available"
    assert count(seeded, ChallengeAttempt) == 0


def test_complete_is_idempotent_and_does_not_move_the_completion_timestamps(learner, seeded):
    remove_challenge(seeded, "greetings")
    first = unit_id_of(seeded, "greetings")
    learner.post(f"/units/{first}/start")
    one = learner.post(f"/units/{first}/complete")
    with seeded() as db:
        row = db.scalar(select(UnitProgress))
        stamps = (row.completed_at, row.passed_at)
    two = learner.post(f"/units/{first}/complete")
    assert one.status_code == two.status_code == 200 and one.json() == two.json()
    with seeded() as db:
        row = db.scalar(select(UnitProgress))
        assert (row.completed_at, row.passed_at) == stamps
        assert db.scalar(select(func.count()).select_from(UnitProgress)) == 1


def test_complete_on_a_unit_with_a_challenge_is_409_and_changes_nothing(learner, seeded):
    first = unit_id_of(seeded, "greetings")
    learner.post(f"/units/{first}/start")
    response = learner.post(f"/units/{first}/complete")
    assert response.status_code == 409
    units = progress_units(learner)
    assert units["greetings"]["status"] == "in_progress" and units["greetings"]["passed"] is False
    assert units["introductions"]["status"] == "locked"


def test_challenge_on_a_unit_without_a_challenge_is_409(learner, seeded):
    remove_challenge(seeded, "greetings")
    first = unit_id_of(seeded, "greetings")
    learner.post(f"/units/{first}/start")
    body = {"attempt_id": new_id(), "answers": [{"question_id": new_id(), "answer": {"option_id": new_id()}}]}
    assert learner.post(f"/units/{first}/challenge", json=body).status_code == 409
    assert count(seeded, ChallengeAttempt) == 0


def test_complete_before_start_is_409_for_both_kinds_of_unit(learner, seeded):
    first = unit_id_of(seeded, "greetings")
    assert learner.post(f"/units/{first}/complete").status_code == 409  # has a challenge
    remove_challenge(seeded, "greetings")
    assert learner.post(f"/units/{first}/complete").status_code == 409  # no challenge but not started
    assert count(seeded, UnitProgress) == 0


def test_complete_on_a_locked_unit_without_challenge_is_403(learner, seeded):
    remove_challenge(seeded, "introductions")
    assert learner.post(f"/units/{unit_id_of(seeded, 'introductions')}/complete").status_code == 403


# =====================================================================================================
# (5) Answer evaluation for every question type (practice endpoint)
# =====================================================================================================

def prepare_question(factory, qtype):
    """Pick a question of this type, publish it, and make it a practice question; returns its loaded form."""
    def run(db):
        q = db.scalars(
            select(Question).join(Unit, Unit.id == Question.unit_id).where(Question.type == qtype)
            .order_by(Question.is_published.desc(), Unit.sort_order, Question.sort_order)
        ).first()
        q.is_published, q.is_challenge = True, False
        if qtype == "listening":
            q.prompt_audio_ref = "audio/listening-test.mp3"
        if qtype == "image_selection":
            for n, option in enumerate(q.options):
                option.image_ref = f"img/option-{n}.png"
        db.flush()
        prepare_question.picked = q.id
    mutate(factory, run)
    return load_question(factory, prepare_question.picked)


ALL_TYPES = ["multiple_choice", "matching", "drag_drop", "sentence_ordering", "fill_blank", "listening", "image_selection"]


@pytest.mark.parametrize("qtype", ALL_TYPES)
def test_every_question_type_evaluates_correct_and_incorrect_answers(veteran, seeded, qtype):
    q = prepare_question(seeded, qtype)
    assert q.type == qtype and q.explanation
    wrong = veteran.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": wrong_answer(q)})
    assert wrong.status_code == 200, wrong.text  # a well-formed wrong answer is NOT a validation error
    assert wrong.json() == {"result": "incorrect", "explanation": q.explanation, "xp_awarded": 0, "attempt_number": 1}
    right = veteran.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)})
    assert right.status_code == 200, right.text
    assert right.json() == {"result": "correct", "explanation": q.explanation, "xp_awarded": 10, "attempt_number": 2}


@pytest.mark.parametrize("qtype", ["drag_drop", "sentence_ordering", "fill_blank"])
def test_tile_answers_in_the_wrong_order_or_incomplete_are_incorrect_not_422(veteran, seeded, qtype):
    q = prepare_question(seeded, qtype)
    ordered = correct_answer(q)["option_ids"]
    attempts = {
        "reversed": list(reversed(ordered)) if len(ordered) > 1 else ordered[::-1] + [str(q.options[-1].id)],
        "prefix": ordered[:-1] or ordered,
        "single": ordered[:1],
    }
    for name, ids in attempts.items():
        if ids == ordered:
            continue
        response = veteran.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": {"option_ids": ids}})
        assert response.status_code == 200 and response.json()["result"] == "incorrect", (name, response.text)


def test_matching_with_swapped_pairs_is_incorrect_not_422(veteran, seeded):
    q = prepare_question(seeded, "matching")
    pairs = correct_answer(q)["pairs"]
    swapped = [{"left_id": pairs[0]["left_id"], "right_id": pairs[1]["right_id"]},
               {"left_id": pairs[1]["left_id"], "right_id": pairs[0]["right_id"]}, *pairs[2:]]
    response = veteran.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": {"pairs": swapped}})
    assert response.status_code == 200 and response.json()["result"] == "incorrect"


def test_matching_pair_order_in_the_request_does_not_matter(veteran, seeded):
    q = prepare_question(seeded, "matching")
    pairs = list(reversed(correct_answer(q)["pairs"]))
    response = veteran.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": {"pairs": pairs}})
    assert response.json()["result"] == "correct"


def test_challenge_evaluates_ordering_fill_blank_and_choice_and_marks_each_question(learner, seeded):
    start(learner, seeded, "greetings")
    qs = questions_of(seeded, "greetings", challenge=True)
    assert {q.type for q in qs} >= {"sentence_ordering", "fill_blank", "multiple_choice"}
    # Per-question marking is only released for a passing attempt (4 of 5 passes at the 70% threshold).
    body = challenge(learner, seeded, "greetings", correct_count=4).json()
    assert body["passed"] is True
    assert [r["result"] for r in body["results"]] == ["correct", "correct", "correct", "correct", "incorrect"]
    assert [r["question_id"] for r in body["results"]] == [str(q.id) for q in qs]
    assert [r["explanation"] for r in body["results"]] == [q.explanation for q in qs]


# =====================================================================================================
# (6) Invalid answers -> 422, nothing stored
# =====================================================================================================

def _bad_answers(q, foreign):
    ids = [str(o.id) for o in q.options]
    foreign_id = str(foreign.options[0].id)
    junk = new_id()
    if q.type in ("multiple_choice", "listening", "image_selection"):
        return {
            "option_ids_for_single_choice": {"option_ids": [ids[0]]},
            "pairs_for_single_choice": {"pairs": [{"left_id": ids[0], "right_id": ids[1]}]},
            "unknown_option": {"option_id": junk},
            "option_of_another_question": {"option_id": foreign_id},
            "non_uuid": {"option_id": "not-a-uuid"},
            "null_option": {"option_id": None},
            "integer_option": {"option_id": 5},
            "empty_answer": {},
            "two_shapes": {"option_id": ids[0], "option_ids": [ids[1]]},
            "extra_field": {"option_id": ids[0], "is_correct": True},
            "empty_list": {"option_ids": []},
        }
    if q.type in ("drag_drop", "sentence_ordering", "fill_blank"):
        return {
            "option_id_for_tiles": {"option_id": ids[0]},
            "pairs_for_tiles": {"pairs": [{"left_id": ids[0], "right_id": ids[1]}]},
            "unknown_option": {"option_ids": [ids[0], junk]},
            "option_of_another_question": {"option_ids": [ids[0], foreign_id]},
            "duplicate_ids": {"option_ids": [ids[0], ids[0]]},
            "empty_list": {"option_ids": []},
            "more_ids_than_options": {"option_ids": ids + [junk]},
            "fifty_one_ids": {"option_ids": [new_id() for _ in range(51)]},
            "non_uuid": {"option_ids": ["x"]},
            "not_a_list": {"option_ids": ids[0]},
            "extra_field": {"option_ids": [ids[0]], "correct_position": 1},
            "empty_answer": {},
        }
    left = [str(o.id) for o in q.options if o.side == "left"]
    right = [str(o.id) for o in q.options if o.side == "right"]
    pairs = [{"left_id": l, "right_id": r} for l, r in zip(left, right)]
    return {
        "missing_pair": {"pairs": pairs[:-1]},
        "duplicate_left": {"pairs": [*pairs[:-1], {"left_id": left[0], "right_id": right[-1]}]},
        "duplicate_right": {"pairs": [*pairs[:-1], {"left_id": left[-1], "right_id": right[0]}]},
        "wrong_side_swapped": {"pairs": [{"left_id": p["right_id"], "right_id": p["left_id"]} for p in pairs]},
        "both_ids_from_left": {"pairs": [{"left_id": left[i], "right_id": left[(i + 1) % len(left)]} for i in range(len(left))]},
        "foreign_option": {"pairs": [*pairs[:-1], {"left_id": left[-1], "right_id": foreign_id}]},
        "extra_pair": {"pairs": [*pairs, {"left_id": junk, "right_id": new_id()}]},
        "option_id_for_matching": {"option_id": ids[0]},
        "option_ids_for_matching": {"option_ids": ids[:2]},
        "extra_field_in_pair": {"pairs": [{**pairs[0], "match_key": "pair1"}, *pairs[1:]]},
        "extra_field_top": {"pairs": pairs, "is_correct": True},
        "empty_pairs": {"pairs": []},
        "non_uuid_in_pair": {"pairs": [{"left_id": "x", "right_id": right[0]}, *pairs[1:]]},
        "empty_answer": {},
    }


@pytest.mark.parametrize("qtype", ALL_TYPES)
def test_malformed_foreign_duplicate_or_wrong_shape_answers_are_422_and_store_nothing(veteran, seeded, qtype):
    q = prepare_question(seeded, qtype)
    foreign = next(x for x in questions_of(seeded, "introductions", challenge=False) if x.type == "multiple_choice")
    before = counts(seeded)
    cases = _bad_answers(q, foreign)
    assert len(cases) >= 11
    for name, answer in cases.items():
        response = veteran.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": answer})
        assert response.status_code == 422, (qtype, name, response.status_code, response.text)
    assert counts(seeded) == before
    assert xp_total(seeded) == 0


def test_bad_request_envelope_is_422_and_stores_nothing(veteran, seeded):
    q = questions_of(seeded, "greetings", challenge=False)[0]
    good = correct_answer(q)
    before = counts(seeded)
    bodies = {
        "missing_submission_id": {"answer": good},
        "non_uuid_submission_id": {"submission_id": "abc", "answer": good},
        "null_submission_id": {"submission_id": None, "answer": good},
        "missing_answer": {"submission_id": new_id()},
        "null_answer": {"submission_id": new_id(), "answer": None},
        "string_answer": {"submission_id": new_id(), "answer": "A"},
        "list_answer": {"submission_id": new_id(), "answer": [good]},
        "extra_top_level": {"submission_id": new_id(), "answer": good, "type": "multiple_choice"},
        "empty_body": {},
    }
    for name, body in bodies.items():
        assert veteran.post(f"/questions/{q.id}/answer", json=body).status_code == 422, name
    assert veteran.post(f"/questions/{q.id}/answer", content=b"not json", headers={"content-type": "application/json"}).status_code == 422
    assert veteran.post(f"/questions/not-a-uuid/answer", json={"submission_id": new_id(), "answer": good}).status_code == 422
    assert counts(seeded) == before


# =====================================================================================================
# (7) Practice rules
# =====================================================================================================

def test_practice_allows_unlimited_retries_with_increasing_attempt_numbers(learner, seeded):
    start(learner, seeded, "greetings")
    q = questions_of(seeded, "greetings", challenge=False)[0]
    numbers = []
    for _ in range(6):
        response = learner.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": wrong_answer(q)})
        assert response.status_code == 200 and response.json()["result"] == "incorrect"
        numbers.append(response.json()["attempt_number"])
    assert numbers == [1, 2, 3, 4, 5, 6]


def test_practice_xp_is_awarded_once_even_after_wrong_answers_and_repeats(learner, seeded):
    start(learner, seeded, "greetings")
    q = questions_of(seeded, "greetings", challenge=False)[0]

    def go(answer):
        return learner.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": answer}).json()

    assert go(wrong_answer(q))["xp_awarded"] == 0
    assert go(correct_answer(q))["xp_awarded"] == 10
    assert go(correct_answer(q))["xp_awarded"] == 0
    assert go(wrong_answer(q))["xp_awarded"] == 0
    assert go(correct_answer(q))["xp_awarded"] == 0
    assert xp_total(seeded) == 10
    other = questions_of(seeded, "greetings", challenge=False)[1]
    assert learner.post(f"/questions/{other.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(other)}).json()["xp_awarded"] == 10
    assert xp_total(seeded) == 20


def test_first_ever_correct_answer_gives_xp_and_attempt_one(learner, seeded):
    start(learner, seeded, "greetings")
    q = questions_of(seeded, "greetings", challenge=False)[0]
    body = learner.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)}).json()
    assert body == {"result": "correct", "explanation": q.explanation, "xp_awarded": 10, "attempt_number": 1}


def test_challenge_question_cannot_be_answered_through_the_practice_endpoint(learner, seeded):
    start(learner, seeded, "greetings")
    q = questions_of(seeded, "greetings", challenge=True)[0]
    response = learner.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)})
    assert response.status_code == 409
    assert count(seeded, QuestionAnswer) == 0


def test_unknown_question_is_404(learner, seeded):
    start(learner, seeded, "greetings")
    response = learner.post(f"/questions/{new_id()}/answer", json={"submission_id": new_id(), "answer": {"option_id": new_id()}})
    assert response.status_code == 404


def test_unpublished_question_is_404_and_unpublished_unit_section_course_hide_their_questions(veteran, seeded):
    q = questions_of(seeded, "greetings", challenge=False)[0]
    body = {"submission_id": new_id(), "answer": correct_answer(q)}
    mutate(seeded, lambda db: setattr(db.get(Question, q.id), "is_published", False))
    assert veteran.post(f"/questions/{q.id}/answer", json=body).status_code == 404
    mutate(seeded, lambda db: setattr(db.get(Question, q.id), "is_published", True))
    assert veteran.post(f"/questions/{q.id}/answer", json={**body, "submission_id": new_id()}).status_code == 200

    def flip(db, published):
        unit = unit_row(db, "greetings")
        unit.is_published = published

    mutate(seeded, lambda db: flip(db, False))
    assert veteran.post(f"/questions/{q.id}/answer", json={**body, "submission_id": new_id()}).status_code == 404
    mutate(seeded, lambda db: flip(db, True))

    def flip_section(db, published):
        db.get(Section, unit_row(db, "greetings").section_id).is_published = published

    mutate(seeded, lambda db: flip_section(db, False))
    assert veteran.post(f"/questions/{q.id}/answer", json={**body, "submission_id": new_id()}).status_code == 404
    mutate(seeded, lambda db: flip_section(db, True))

    def flip_course(db, published):
        section = db.get(Section, unit_row(db, "greetings").section_id)
        db.get(Course, section.course_id).is_published = published

    mutate(seeded, lambda db: flip_course(db, False))
    assert veteran.post(f"/questions/{q.id}/answer", json={**body, "submission_id": new_id()}).status_code == 404
    mutate(seeded, lambda db: flip_course(db, True))
    assert veteran.post(f"/questions/{q.id}/answer", json={**body, "submission_id": new_id()}).status_code == 200


def test_answer_before_start_is_409_and_stores_nothing(learner, seeded):
    q = questions_of(seeded, "greetings", challenge=False)[0]
    response = learner.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)})
    assert response.status_code == 409
    assert counts(seeded) == {t.__tablename__: 0 for t in NEW_TABLES}


def test_challenge_before_start_is_409_and_stores_nothing(learner, seeded):
    assert challenge(learner, seeded, "greetings").status_code == 409
    assert counts(seeded) == {t.__tablename__: 0 for t in NEW_TABLES}


# =====================================================================================================
# (8) Challenge validation
# =====================================================================================================

def _challenge_cases(seeded):
    qs = questions_of(seeded, "greetings", challenge=True)
    full = challenge_body(qs)["answers"]
    foreign = next(x for x in questions_of(seeded, "introductions", challenge=True))
    practice = questions_of(seeded, "greetings", challenge=False)[0]
    unpublished = questions_of(seeded, "greetings", challenge=True, published=False)[0]
    return {
        "missing_question": full[:-1],
        "extra_foreign_question": [*full, {"question_id": str(foreign.id), "answer": correct_answer(foreign)}],
        "foreign_replaces_one": [*full[:-1], {"question_id": str(foreign.id), "answer": correct_answer(foreign)}],
        "duplicate_question": [*full[:-1], full[0]],
        "same_question_twice_extra": [*full, full[0]],
        "practice_question_mixed_in": [*full[:-1], {"question_id": str(practice.id), "answer": correct_answer(practice)}],
        "unpublished_question_mixed_in": [*full[:-1], {"question_id": str(unpublished.id), "answer": correct_answer(unpublished)}],
        "random_question_id": [*full[:-1], {"question_id": new_id(), "answer": {"option_id": new_id()}}],
        "empty_list": [],
        "single_answer": full[:1],
    }


def test_challenge_must_answer_every_published_challenge_question_exactly_once(learner, seeded):
    start(learner, seeded, "greetings")
    unit = unit_id_of(seeded, "greetings")
    before = counts(seeded)
    for name, answers in _challenge_cases(seeded).items():
        response = learner.post(f"/units/{unit}/challenge", json={"attempt_id": new_id(), "answers": answers})
        assert response.status_code == 422, (name, response.status_code, response.text)
    assert counts(seeded) == before
    assert progress_units(learner)["greetings"]["attempts_count"] == 0
    assert progress_units(learner)["greetings"]["last_score"] is None
    assert xp_total(seeded) == 0


def test_one_malformed_answer_rejects_the_whole_challenge_and_stores_nothing(learner, seeded):
    start(learner, seeded, "greetings")
    unit = unit_id_of(seeded, "greetings")
    qs = questions_of(seeded, "greetings", challenge=True)
    before = counts(seeded)
    for index in range(len(qs)):
        body = challenge_body(qs)
        q = qs[index]
        malformed = [{"option_id": new_id()}] if q.type != "multiple_choice" else [{"option_ids": [new_id()]}]
        body["answers"][index]["answer"] = malformed[0]
        response = learner.post(f"/units/{unit}/challenge", json=body)
        assert response.status_code == 422, (index, q.type, response.text)
    assert counts(seeded) == before
    # the same attempt id is still usable afterwards with a valid body
    ok = learner.post(f"/units/{unit}/challenge", json=challenge_body(qs))
    assert ok.status_code == 200 and ok.json()["attempt_number"] == 1


def test_challenge_envelope_validation(learner, seeded):
    start(learner, seeded, "greetings")
    unit = unit_id_of(seeded, "greetings")
    qs = questions_of(seeded, "greetings", challenge=True)
    good = challenge_body(qs)
    bad = {
        "missing_attempt_id": {"answers": good["answers"]},
        "non_uuid_attempt_id": {"attempt_id": "x", "answers": good["answers"]},
        "missing_answers": {"attempt_id": new_id()},
        "answers_not_list": {"attempt_id": new_id(), "answers": "x"},
        "answer_item_missing_question_id": {"attempt_id": new_id(), "answers": [{"answer": {"option_id": new_id()}}]},
        "answer_item_extra_field": {"attempt_id": new_id(), "answers": [{**good["answers"][0], "is_correct": True}]},
        "extra_top_level": {**good, "score": 100},
        "over_100_answers": {"attempt_id": new_id(), "answers": good["answers"] * 21},
    }
    for name, body in bad.items():
        assert learner.post(f"/units/{unit}/challenge", json=body).status_code == 422, name
    assert count(seeded, ChallengeAttempt) == 0


# =====================================================================================================
# (9) Idempotency
# =====================================================================================================

def test_practice_replay_returns_the_identical_body_without_new_rows_or_xp(learner, seeded):
    start(learner, seeded, "greetings")
    q = questions_of(seeded, "greetings", challenge=False)[0]
    request = {"submission_id": new_id(), "answer": correct_answer(q)}
    first = learner.post(f"/questions/{q.id}/answer", json=request)
    second = learner.post(f"/questions/{q.id}/answer", json=request)
    third = learner.post(f"/questions/{q.id}/answer", json=request)
    assert first.status_code == second.status_code == third.status_code == 200
    assert first.json() == second.json() == third.json()
    assert first.json()["xp_awarded"] == 10 and first.json()["attempt_number"] == 1
    assert count(seeded, QuestionAnswer) == 1 and xp_total(seeded) == 10
    # the next genuinely new submission continues from attempt 2 and gets no XP
    nxt = learner.post(f"/questions/{q.id}/answer", json={"submission_id": new_id(), "answer": correct_answer(q)}).json()
    assert nxt["attempt_number"] == 2 and nxt["xp_awarded"] == 0


def test_practice_replay_of_an_incorrect_answer_is_stable(learner, seeded):
    start(learner, seeded, "greetings")
    q = questions_of(seeded, "greetings", challenge=False)[0]
    request = {"submission_id": new_id(), "answer": wrong_answer(q)}
    one = learner.post(f"/questions/{q.id}/answer", json=request).json()
    two = learner.post(f"/questions/{q.id}/answer", json=request).json()
    assert one == two and one["result"] == "incorrect" and count(seeded, QuestionAnswer) == 1


def test_practice_same_key_with_a_different_answer_is_409_and_keeps_the_stored_row(learner, seeded):
    start(learner, seeded, "greetings")
    q = questions_of(seeded, "greetings", challenge=False)[0]
    key = new_id()
    first = learner.post(f"/questions/{q.id}/answer", json={"submission_id": key, "answer": wrong_answer(q)})
    clash = learner.post(f"/questions/{q.id}/answer", json={"submission_id": key, "answer": correct_answer(q)})
    assert first.status_code == 200 and clash.status_code == 409
    assert count(seeded, QuestionAnswer) == 1 and xp_total(seeded) == 0


def test_practice_same_key_for_a_different_question_is_409(learner, seeded):
    start(learner, seeded, "greetings")
    q1, q2 = questions_of(seeded, "greetings", challenge=False)[:2]
    key = new_id()
    assert learner.post(f"/questions/{q1.id}/answer", json={"submission_id": key, "answer": correct_answer(q1)}).status_code == 200
    clash = learner.post(f"/questions/{q2.id}/answer", json={"submission_id": key, "answer": correct_answer(q2)})
    assert clash.status_code == 409
    assert count(seeded, QuestionAnswer) == 1


def test_challenge_replay_returns_the_identical_body_one_attempt_and_no_extra_xp(learner, seeded):
    start(learner, seeded, "greetings")
    key = new_id()
    first = challenge(learner, seeded, "greetings", attempt_id=key)
    second = challenge(learner, seeded, "greetings", attempt_id=key)
    assert first.status_code == second.status_code == 200
    assert first.json() == second.json()
    assert first.json()["xp_awarded"] == 50 and first.json()["attempt_number"] == 1
    assert count(seeded, ChallengeAttempt) == 1 and count(seeded, QuestionAnswer) == 5
    assert xp_total(seeded) == 50
    assert progress_units(learner)["greetings"]["attempts_count"] == 1


def test_failed_challenge_replay_is_identical_and_does_not_count_twice(learner, seeded):
    start(learner, seeded, "greetings")
    key = new_id()
    first = challenge(learner, seeded, "greetings", correct_count=2, attempt_id=key)
    second = challenge(learner, seeded, "greetings", correct_count=2, attempt_id=key)
    assert first.json() == second.json() and first.json()["passed"] is False
    assert progress_units(learner)["greetings"]["attempts_count"] == 1


def test_replaying_a_failed_attempt_after_a_later_pass_still_returns_the_stored_result(learner, seeded):
    start(learner, seeded, "greetings")
    key = new_id()
    failed = challenge(learner, seeded, "greetings", correct_count=2, attempt_id=key).json()
    assert pass_ok(challenge(learner, seeded, "greetings"))
    replay = challenge(learner, seeded, "greetings", correct_count=2, attempt_id=key)
    assert replay.status_code == 200
    # Spec 13.1 decision 8: the same key and payload must return the STORED result.
    assert replay.json() == failed


def pass_ok(response):
    return response.status_code == 200 and response.json()["passed"] is True


def test_challenge_same_key_with_a_different_payload_is_409(learner, seeded):
    start(learner, seeded, "greetings")
    key = new_id()
    assert challenge(learner, seeded, "greetings", correct_count=2, attempt_id=key).status_code == 200
    clash = challenge(learner, seeded, "greetings", correct_count=5, attempt_id=key)
    assert clash.status_code == 409
    assert count(seeded, ChallengeAttempt) == 1 and xp_total(seeded) == 0


def test_challenge_payload_order_does_not_change_the_fingerprint(learner, seeded):
    start(learner, seeded, "greetings")
    qs = questions_of(seeded, "greetings", challenge=True)
    body = challenge_body(qs)
    unit = unit_id_of(seeded, "greetings")
    first = learner.post(f"/units/{unit}/challenge", json=body)
    shuffled = {**body, "answers": list(reversed(body["answers"]))}
    second = learner.post(f"/units/{unit}/challenge", json=shuffled)
    assert first.status_code == second.status_code == 200 and first.json() == second.json()
    assert count(seeded, ChallengeAttempt) == 1


def test_challenge_same_key_for_a_different_unit_is_409(learner, seeded):
    pass_unit(learner, seeded, "greetings")
    start(learner, seeded, "introductions")
    key = new_id()
    assert challenge(learner, seeded, "greetings", attempt_id=key).status_code == 200
    clash = challenge(learner, seeded, "introductions", attempt_id=key)
    assert clash.status_code == 409


def test_the_same_keys_used_by_two_users_do_not_conflict(client, seeded):
    sub, att = new_id(), new_id()
    results = {}
    for name, token in (("alice", "alice-token"), ("bob", "bob-token")):
        onboard(client, token, unlock_all=False)
        start(client, seeded, "greetings")
        q = questions_of(seeded, "greetings", challenge=False)[0]
        practice = client.post(f"/questions/{q.id}/answer", json={"submission_id": sub, "answer": correct_answer(q)})
        chall = challenge(client, seeded, "greetings", attempt_id=att)
        assert practice.status_code == 200 and chall.status_code == 200, (name, practice.text, chall.text)
        results[name] = (practice.json(), chall.json())
    assert results["alice"] == results["bob"]
    assert results["bob"][0]["xp_awarded"] == 10 and results["bob"][1]["xp_awarded"] == 50
    assert count(seeded, QuestionAnswer) == 2 + 10 and count(seeded, ChallengeAttempt) == 2
    assert xp_total(seeded) == 2 * 60


# =====================================================================================================
# (10) Vocabulary history
# =====================================================================================================

def vocab(client, **params):
    response = client.get("/vocabulary", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def test_vocabulary_is_empty_before_any_start_and_gets_never_create_rows(learner, seeded):
    before = counts(seeded)
    assert vocab(learner) == {"items": [], "total": 0, "limit": 50, "offset": 0}
    assert learner.get("/progress").status_code == 200
    assert counts(seeded) == before == {t.__tablename__: 0 for t in NEW_TABLES}


def test_start_records_exactly_the_units_words_and_repeated_start_changes_nothing(learner, seeded):
    start(learner, seeded, "greetings")
    page = vocab(learner)
    assert page["total"] == 8 and {i["word"] for i in page["items"]} == {
        "Hallo", "Guten Morgen", "Guten Tag", "Guten Abend", "Auf Wiedersehen", "Tschüss", "Danke", "Bitte"}
    assert set(page["items"][0]) == {"id", "word", "pronunciation", "audio_ref", "meaning", "meaning_language", "is_fallback", "status", "last_reviewed_at"}
    snapshot = counts(seeded)
    for _ in range(3):
        assert start(learner, seeded, "greetings").status_code == 200
    assert counts(seeded) == snapshot
    assert vocab(learner)["total"] == 8


def test_starting_a_second_unit_adds_only_its_own_words(learner, seeded):
    pass_unit(learner, seeded, "greetings")
    assert count(seeded, UserVocabulary) == 8
    start(learner, seeded, "introductions")
    page = vocab(learner)
    assert page["total"] == 16 and count(seeded, UserVocabulary) == 16
    assert {"ich", "du", "Name"} <= {i["word"] for i in page["items"]}
    with seeded() as db:
        assert db.scalar(select(func.count(func.distinct(UserVocabulary.vocabulary_id)))) == 16


def test_failing_to_unlock_a_unit_records_none_of_its_words(learner, seeded):
    start(learner, seeded, "greetings")
    assert learner.post(f"/units/{unit_id_of(seeded, 'introductions')}/start").status_code == 403
    assert count(seeded, UserVocabulary) == 8


def test_words_added_to_a_unit_later_are_recorded_by_the_next_start_without_duplicates(learner, seeded):
    start(learner, seeded, "greetings")

    def add(db):
        word = Vocabulary(unit_id=unit_row(db, "greetings").id, word="Zebra", pronunciation=None, sort_order=99)
        word.translations.append(VocabularyTranslation(language_code="en", meaning="zebra animal"))
        db.add(word)
    mutate(seeded, add)
    assert vocab(learner)["total"] == 8  # GET does not discover new words
    start(learner, seeded, "greetings")
    assert vocab(learner)["total"] == 9 and count(seeded, UserVocabulary) == 9


def test_vocabulary_is_ordered_by_lower_word_then_word_then_id(learner, seeded):
    def add(db):
        greet, intro = unit_row(db, "greetings").id, unit_row(db, "introductions").id
        for unit_id, word, sort in ((greet, "hallo", 91), (greet, "apfel", 92), (greet, "Apfel", 93), (intro, "Danke", 94),
                                    (greet, "zebra", 95), (greet, "Zebra", 96)):
            item = Vocabulary(unit_id=unit_id, word=word, sort_order=sort)
            item.translations.append(VocabularyTranslation(language_code="en", meaning=f"m-{word}"))
            db.add(item)
    mutate(seeded, add)
    pass_unit(learner, seeded, "greetings")
    start(learner, seeded, "introductions")
    items = vocab(learner, limit=100)["items"]
    keys = [(i["word"].lower(), i["word"], uuid.UUID(i["id"])) for i in items]
    assert keys == sorted(keys)
    words = [i["word"] for i in items]
    assert words.index("Apfel") < words.index("apfel")  # same lower(), then case-sensitive word
    assert words.index("Hallo") < words.index("hallo")
    assert [w for w in words if w == "Danke"] == ["Danke", "Danke"]  # same word in two units is two entries, id-ordered


def test_paging_defaults_limits_and_validation(learner, seeded):
    pass_unit(learner, seeded, "greetings")
    start(learner, seeded, "introductions")
    assert vocab(learner)["limit"] == 50
    assert vocab(learner, limit=100)["limit"] == 100
    assert vocab(learner, limit=1)["items"].__len__() == 1
    for params in ({"limit": 101}, {"limit": 0}, {"limit": -1}, {"offset": -1}, {"limit": "abc"}, {"offset": "x"}):
        assert learner.get("/vocabulary", params=params).status_code == 422, params


def test_paging_stitches_together_without_gaps_or_duplicates(learner, seeded):
    pass_unit(learner, seeded, "greetings")
    start(learner, seeded, "introductions")
    full = vocab(learner, limit=100)["items"]
    assert len(full) == 16
    for size in (1, 3, 5, 7, 16):
        stitched, offset = [], 0
        while True:
            page = vocab(learner, limit=size, offset=offset)
            assert page["total"] == 16 and page["limit"] == size and page["offset"] == offset
            if not page["items"]:
                break
            stitched += page["items"]
            offset += size
        assert [i["id"] for i in stitched] == [i["id"] for i in full], size
        assert len({i["id"] for i in stitched}) == 16
    beyond = vocab(learner, offset=500)
    assert beyond["items"] == [] and beyond["total"] == 16


def test_search_matches_word_and_meaning_case_insensitively(learner, seeded):
    start(learner, seeded, "greetings")
    assert [i["word"] for i in vocab(learner, q="HALLO")["items"]] == ["Hallo"]
    assert [i["word"] for i in vocab(learner, q="hAlLo")["items"]] == ["Hallo"]
    by_meaning = vocab(learner, q="GOOD")
    assert {i["word"] for i in by_meaning["items"]} == {"Guten Morgen", "Guten Tag", "Guten Abend", "Auf Wiedersehen"}
    assert by_meaning["total"] == 4
    assert [i["word"] for i in vocab(learner, q="thank YOU")["items"]] == ["Danke"]
    assert vocab(learner, q="nothing-matches")["items"] == []
    assert vocab(learner, q="   ")["total"] == 8  # blank search = no filter
    assert vocab(learner, q="good", limit=2)["total"] == 4  # total counts the filtered set, not the page


def test_search_treats_percent_underscore_and_backslash_literally(learner, seeded):
    def add(db):
        item = Vocabulary(unit_id=unit_row(db, "greetings").id, word="100%_sure", sort_order=99)
        item.translations.append(VocabularyTranslation(language_code="en", meaning="a literal wildcard test"))
        db.add(item)
    mutate(seeded, add)
    start(learner, seeded, "greetings")
    assert vocab(learner)["total"] == 9
    for needle in ("%", "_", "0%_", "100%_sure"):
        assert [i["word"] for i in vocab(learner, q=needle)["items"]] == ["100%_sure"], needle
    assert vocab(learner, q="%sure")["items"] == []  # '%' is literal, so this is not a wildcard
    assert vocab(learner, q="h_llo")["items"] == []  # '_' must not match any single character
    assert vocab(learner, q="\\")["items"] == []
    assert learner.get("/vocabulary", params={"q": "x" * 101}).status_code == 422


def test_english_interface_learner_gets_english_meanings_without_fallback_flag(learner, seeded):
    start(learner, seeded, "greetings")
    items = {i["word"]: i for i in vocab(learner)["items"]}
    assert items["Hallo"]["meaning"] == "Hello"
    assert all(i["meaning_language"] == "en" and i["is_fallback"] is False for i in items.values())


def test_hindi_interface_learner_gets_the_english_fallback_then_hindi_when_it_exists(client, seeded):
    onboard(client, interface="hi", unlock_all=False)
    start(client, seeded, "greetings")
    items = {i["word"]: i for i in vocab(client)["items"]}
    assert items["Hallo"]["meaning"] == "Hello"
    assert all(i["meaning_language"] == "en" and i["is_fallback"] is True for i in items.values())

    def add(db):
        word = db.scalar(select(Vocabulary).where(Vocabulary.word == "Hallo"))
        db.add(VocabularyTranslation(vocabulary_id=word.id, language_code="hi", meaning="नमस्ते"))
    mutate(seeded, add)
    items = {i["word"]: i for i in vocab(client)["items"]}
    assert (items["Hallo"]["meaning"], items["Hallo"]["meaning_language"], items["Hallo"]["is_fallback"]) == ("नमस्ते", "hi", False)
    assert items["Danke"]["is_fallback"] is True and items["Danke"]["meaning_language"] == "en"
    assert [i["word"] for i in vocab(client, q="नमस्ते")["items"]] == ["Hallo"]  # the interface-language meaning is searchable
    assert [i["word"] for i in vocab(client, q="thank")["items"]] == ["Danke"]  # and so is the English fallback


@pytest.mark.parametrize("level", ["unit", "section", "course"])
def test_words_from_unpublished_content_are_hidden_and_return_when_republished(learner, seeded, level):
    start(learner, seeded, "greetings")
    assert vocab(learner)["total"] == 8

    def target(db):
        unit = unit_row(db, "greetings")
        section = db.get(Section, unit.section_id)
        return {"unit": unit, "section": section, "course": db.get(Course, section.course_id)}[level]

    mutate(seeded, lambda db: setattr(target(db), "is_published", False))
    assert vocab(learner) == {"items": [], "total": 0, "limit": 50, "offset": 0}
    assert vocab(learner, q="hallo")["total"] == 0
    assert count(seeded, UserVocabulary) == 8  # history is kept, only hidden
    mutate(seeded, lambda db: setattr(target(db), "is_published", True))
    assert vocab(learner)["total"] == 8


def test_switching_learning_language_hides_german_words_and_switching_back_restores_them(learner, seeded):
    pass_unit(learner, seeded, "greetings")
    assert vocab(learner)["total"] == 8
    switched = learner.put("/onboarding/languages", json={"interface_language": "en", "learning_language": "es"})
    assert switched.status_code == 200, switched.text
    assert vocab(learner) == {"items": [], "total": 0, "limit": 50, "offset": 0}
    assert learner.get("/progress").json() == {"courses": []}
    assert count(seeded, UserVocabulary) == 8
    back = learner.put("/onboarding/languages", json={"interface_language": "en", "learning_language": "de"})
    assert back.status_code == 200
    assert vocab(learner)["total"] == 8
    assert progress_units(learner)["greetings"]["status"] == "completed"


# =====================================================================================================
# (11) GET /progress
# =====================================================================================================

def test_progress_response_has_only_the_documented_keys(learner, seeded):
    body = learner.get("/progress").json()
    assert set(body) == {"courses"}
    course = body["courses"][0]
    assert set(course) == {"course_id", "title", "level", "units_total", "units_completed", "percent_complete", "units"}
    assert all(set(u) == ITEM_KEYS for u in course["units"])
    start(learner, seeded, "greetings")
    challenge(learner, seeded, "greetings", correct_count=3)
    scored = learner.get("/progress").json()["courses"][0]["units"][0]
    assert set(scored["last_score"]) == {"correct", "total", "percent"}


def test_progress_through_the_whole_journey(learner, seeded):
    def view():
        course = learner.get("/progress").json()["courses"][0]
        return course, {u["slug"]: u for u in course["units"]}

    course, units = view()
    assert list(units) == ["greetings", "introductions", "people-and-family"]
    assert (course["units_total"], course["units_completed"], course["percent_complete"]) == (3, 0, 0)
    assert course["level"] == "A1" and course["title"]
    for u in units.values():
        assert (u["attempts_count"], u["last_score"], u["passed"], u["challenge_question_count"]) == (0, None, False, 5)
    assert units["greetings"]["section_title"] and units["greetings"]["title"] == "Greetings"

    start(learner, seeded, "greetings")
    challenge(learner, seeded, "greetings", correct_count=3)
    course, units = view()
    assert units["greetings"]["attempts_count"] == 1 and units["greetings"]["last_score"] == {"correct": 3, "total": 5, "percent": 60}
    assert units["greetings"]["status"] == "in_progress" and course["units_completed"] == 0

    challenge(learner, seeded, "greetings")
    course, units = view()
    assert units["greetings"]["status"] == "completed" and units["greetings"]["passed"] is True
    assert units["greetings"]["attempts_count"] == 2 and units["greetings"]["last_score"]["percent"] == 100
    assert (course["units_completed"], course["percent_complete"]) == (1, 33)

    pass_unit(learner, seeded, "introductions")
    course, _ = view()
    assert (course["units_completed"], course["percent_complete"]) == (2, 67)  # 66.67 rounds half up to 67

    pass_unit(learner, seeded, "people-and-family")
    course, _ = view()
    assert (course["units_completed"], course["percent_complete"]) == (3, 100)


def test_progress_is_persisted_across_sessions(client, seeded):
    onboard(client, unlock_all=False)
    pass_unit(client, seeded, "greetings")
    before = client.get("/progress").json()
    client.post("/auth/logout")
    login(client)
    assert client.get("/progress").json() == before


def test_progress_course_filter_unknown_and_foreign_courses(learner, seeded):
    course_id = learner.get("/courses").json()[0]["id"]
    assert learner.get(f"/progress?course_id={course_id}").json() == learner.get("/progress").json()
    assert learner.get(f"/progress?course_id={new_id()}").status_code == 404
    assert learner.get("/progress?course_id=nope").status_code == 422

    def add(db):
        db.add(Course(slug="es-a1", language_code="es", level="A1", title="Spanish A1", is_published=True))
        db.add(Course(slug="de-a1-draft", language_code="de", level="A2", title="German draft", is_published=False))
    mutate(seeded, add)
    with seeded() as db:
        spanish = str(db.scalar(select(Course.id).where(Course.slug == "es-a1")))
        draft = str(db.scalar(select(Course.id).where(Course.slug == "de-a1-draft")))
    assert learner.get(f"/progress?course_id={spanish}").status_code == 404  # other language
    assert learner.get(f"/progress?course_id={draft}").status_code == 404  # unpublished
    assert len(learner.get("/progress").json()["courses"]) == 1


def test_progress_lists_a_second_german_course_in_level_order_and_filter_selects_one(learner, seeded):
    def add(db):
        course = Course(slug="de-a2", language_code="de", level="A2", title="German A2", is_published=True)
        section = Section(slug="s", title="S", sort_order=1, is_published=True)
        course.sections.append(section)
        section.units.append(Unit(slug="a2-unit", title="A2 unit", sort_order=1, is_published=True))
        db.add(course)
    mutate(seeded, add)
    body = learner.get("/progress").json()
    assert [c["level"] for c in body["courses"]] == ["A1", "A2"]
    a2 = body["courses"][1]
    assert a2["units"][0]["status"] == "locked"  # one path per language: A2 unlocks after the A1 units
    only = learner.get(f"/progress?course_id={a2['course_id']}").json()
    assert [c["title"] for c in only["courses"]] == ["German A2"]
