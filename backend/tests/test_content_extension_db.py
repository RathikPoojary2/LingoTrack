"""The curriculum extension loaded into a database (MOCKED: in-memory SQLite; the real Neon database is never touched)."""
import uuid

from sqlalchemy import func, select

import app.seed.content as seed_module
from app.models.course import Section, Unit
from app.models.question import Question
from app.models.vocabulary import SentenceTranslation, Vocabulary, VocabularyTranslation
from app.seed.content import seed_content
from app.seed.content_data_more import ALL_UNITS
from tests.content_fixtures import onboard, seeded, seeded_full, session_factory, client, verifier  # noqa: F401


def counts(factory):
    with factory() as db:
        return {
            m.__tablename__: db.scalar(select(func.count()).select_from(m))
            for m in (Section, Unit, Vocabulary, VocabularyTranslation, SentenceTranslation, Question)
        }


def test_full_seed_loads_three_sections_ten_units_and_hindi(seeded_full):
    c = counts(seeded_full)
    assert c["sections"] == 3 and c["units"] == 10
    assert c["vocabulary"] == sum(len(u.vocabulary) for u in ALL_UNITS) == 89
    assert c["vocabulary_translations"] == 2 * c["vocabulary"]
    assert c["sentence_translations"] == 2 * sum(len(u.sentences) for u in ALL_UNITS)
    assert c["questions"] == sum(len(u.questions) for u in ALL_UNITS)


def test_upgrading_the_old_seed_keeps_every_existing_row_and_only_adds(session_factory, monkeypatch):
    """What would happen on Neon: the three-unit seed is already there and learners have progress; the new seed must only add."""
    with monkeypatch.context() as m:
        m.setattr(seed_module, "EXTRA_SECTIONS", ())
        m.setattr(seed_module, "EXTRA_MEANINGS", {})
        m.setattr(seed_module, "OTHER_COURSES", [])
        with session_factory() as db:
            seed_content(db)
            db.commit()
            before_units = {i for i in db.scalars(select(Unit.id))}
            before_flags = {q.id: q.is_published for q in db.scalars(select(Question))}
            retired = next(iter(before_flags))
            db.get(Question, retired).is_published = False  # an admin retired a question
            db.commit()
    monkeypatch.setattr(seed_module, "OTHER_COURSES", [])  # this test is about the German upgrade path
    with session_factory() as db:
        seed_content(db)
        db.commit()
        assert before_units <= {i for i in db.scalars(select(Unit.id))}
        assert set(before_flags) <= {i for i in db.scalars(select(Question.id))}
        assert db.get(Question, retired).is_published is False  # re-seeding never republishes
        assert db.scalar(select(func.count()).select_from(Unit)) == 10


def test_hindi_learner_sees_hindi_meanings(client, seeded_full):
    onboard(client, "alice-token", interface="hi", learning="de", unlock_all=True)
    course = client.get("/courses").json()[0]
    units = [u for s in client.get(f"/courses/{course['id']}").json()["sections"] for u in s["units"]]
    unit = client.get(f"/units/{units[0]['id']}").json()
    hallo = next(w for w in unit["vocabulary"] if w["word"] == "Hallo")
    assert hallo["meaning"] == "नमस्ते" and hallo["meaning_language"] == "hi" and hallo["is_fallback"] is False
    assert unit["sentences"][0]["translation_language"] == "hi" and unit["sentences"][0]["is_fallback"] is False


def test_the_path_runs_through_three_regions_and_later_units_are_locked(client, seeded_full):
    onboard(client, "bob-token", unlock_all=False)
    course = client.get("/courses").json()[0]
    tree = client.get(f"/courses/{course['id']}").json()
    assert [s["title"] for s in tree["sections"]] == ["Foundation", "Everyday Life", "Out and About"]
    flat = [u for s in tree["sections"] for u in s["units"]]
    assert [u["status"] for u in flat] == ["available"] + ["locked"] * 9
    locked = flat[3]
    assert client.post(f"/units/{locked['id']}/start").status_code == 403
    assert client.get(f"/units/{locked['id']}/questions").status_code == 403
    assert isinstance(uuid.UUID(locked["id"]), uuid.UUID)
