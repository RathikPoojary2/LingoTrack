"""The Speaking Adventure: the map data, the characters, sessions with a character or a quest, and the quest-aware review.

MOCKED: SQLite, a fake Google verifier, a FAKE Gemini token provider and a FAKE review model. Nothing here contacts Google, so nothing
here proves that a voice sounds right or that a real model judges a quest correctly: these tests check what LingoTrack SENDS (the
instructions and the voice), what it SHOWS, and that a quest can only be completed by evidence found in the transcript.
"""
import logging
from types import SimpleNamespace

import pytest

import app.services.speaking as speaking_module
import app.services.speaking_feedback as feedback_module
from app.services import speaking_characters, speaking_quests
from app.services.speaking_feedback import FeedbackUnavailable, assess_quest, evidence_in_transcript, get_feedback_llm
from app.services.speaking_provider import IssuedToken, get_speaking_provider
from app.services.speaking_scenarios import SCENARIOS, build_instruction
from tests.content_fixtures import client, login, onboard, seeded, session_factory, verifier  # noqa: F401


class FakeProvider:
    def __init__(self):
        self.calls = []

    def create_token(self, model, system_instruction, expire_time, new_session_expire_time, voice=None):
        self.calls.append(SimpleNamespace(model=model, instruction=system_instruction, voice=voice))
        return IssuedToken(token=f"auth_tokens/ephemeral-{len(self.calls)}")


class FakeLLM:
    def __init__(self, result=None, error=None):
        self.result, self.error, self.calls = result, error, []

    def generate_json(self, *, system, prompt, temperature=0.3):
        self.calls.append(SimpleNamespace(system=system, prompt=prompt))
        if self.error:
            raise self.error
        return self.result


QUEST = speaking_quests.QUESTS["village-merchant"]
TURNS = [
    {"speaker": "tutor", "text": "Willkommen! Was möchten Sie?"},
    {"speaker": "learner", "text": "Ich möchte einen Apfel"},
    {"speaker": "learner", "text": "Wie viel kostet das?"},
    {"speaker": "learner", "text": "Danke, ich nehme ihn"},
]
ALL_MET = [
    {"met": True, "evidence": "Ich möchte einen Apfel"},
    {"met": True, "evidence": "Wie viel kostet das"},
    {"met": True, "evidence": "ich nehme ihn"},
]
BASE = {"useful_phrases": [], "corrections": [], "improved_sentences": [], "next_practice": "Keep going."}


@pytest.fixture(autouse=True)
def clean_state():
    speaking_module.reset_state()
    feedback_module.reset_state()
    yield
    speaking_module.reset_state()
    feedback_module.reset_state()


@pytest.fixture
def gemini(client):
    provider = FakeProvider()
    client.app.dependency_overrides[get_speaking_provider] = lambda: provider
    return provider


@pytest.fixture
def llm(client):
    holder = SimpleNamespace(model=FakeLLM({**BASE, "objectives": ALL_MET}))
    client.app.dependency_overrides[get_feedback_llm] = lambda: holder.model
    return holder


@pytest.fixture
def learner(client, seeded, gemini):
    onboard(client, interface="en", learning="de", level="A1", unlock_all=False)
    return client


def session(client, **body):
    return client.post("/speaking/session", json={"scenario": "restaurant", **body})


def review(client, **body):
    payload = {"language": "de", "level": "A1", "scenario": "shopping", "duration_seconds": 95, "turns": TURNS, "quest": "village-merchant"}
    return client.post("/speaking/feedback", json={**payload, **body})


# ------------------------------------------------------------------ the map and the characters (static definitions)
def test_the_adventure_has_five_locations_with_quests_and_four_characters(learner):
    body = learner.get("/speaking/adventure").json()
    assert [loc["name"] for loc in body["locations"]] == [
        "Whispering Village", "Traveller's Harbour", "Royal Academy", "Enchanted Forest", "Dragon's Citadel",
    ]
    assert [c["name"] for c in body["characters"]] == ["Sherlock Holmes", "Hermione Granger", "Jack Sparrow", "Tony Stark"]
    assert all(loc["quests"] for loc in body["locations"]) and body["progress_tracking"] is False
    titles = {q["title"] for loc in body["locations"] for q in loc["quests"]}
    assert {"Introduce yourself", "Buy something from the merchant", "Ask for directions", "Order food", "Ask about prices"} <= titles
    assert {"Book a hotel room", "Purchase a ticket", "Attend an interview", "Tell a story", "Debate a topic", "Negotiate a solution"} <= titles


def test_every_quest_has_everything_the_spec_asks_for_and_points_at_a_real_character_and_topic(learner):
    for loc in learner.get("/speaking/adventure").json()["locations"]:
        for q in loc["quests"]:
            assert q["title"] and q["description"] and q["level"] and q["scenario"] in SCENARIOS and q["character_id"] in speaking_characters.CHARACTERS
            assert q["objectives"] and q["completion"] and q["vocabulary_topics"] and q["reward"]["xp"] > 0 and q["reward"]["awarded"] is False
            assert q["location_id"] == loc["id"] and q["min_learner_turns"] >= 2


def test_characters_carry_the_configuration_the_spec_asks_for_and_name_no_language(learner):
    for c in learner.get("/speaking/adventure").json()["characters"]:
        assert all(c[k] for k in ("id", "name", "description", "personality", "style", "voice", "avatar")) and c["scenarios"]
        assert c["min_level"] <= c["max_level"]
    for char in speaking_characters.CHARACTERS.values():
        text = " ".join([char.description, char.personality, char.style]).lower()
        assert not any(name in text for name in ("german", "french", "hindi", "kannada", "japanese", "spanish")), char.id  # works with any language


def test_the_map_recommends_a_location_from_the_saved_level_and_locks_nothing(client, seeded, gemini):
    onboard(client, interface="en", learning="de", level="A1", unlock_all=False)
    body = client.get("/speaking/adventure").json()
    assert body["learner_level"] == "A1" and body["recommended_location"] == "village"
    assert [loc["recommended"] for loc in body["locations"]] == [True, False, False, False, False]
    assert speaking_quests.recommended_location("B2") == "forest" and speaking_quests.recommended_location("C2") == "citadel"
    client.put("/onboarding/languages", json={"interface_language": "en", "learning_language": "de", "level": "C1"})
    assert client.get("/speaking/adventure").json()["recommended_location"] == "citadel"


def test_the_adventure_needs_a_signed_in_onboarded_learner(client, seeded, gemini):
    assert client.get("/speaking/adventure").status_code == 401
    login(client)
    assert client.get("/speaking/adventure").status_code == 403


# ------------------------------------------------------------------ sessions with a character or a quest
def test_a_session_without_a_character_or_quest_is_unchanged(learner, gemini):
    body = session(learner).json()
    assert body["character"] is None and body["quest"] is None
    assert gemini.calls[0].voice is None and "Your name is" not in gemini.calls[0].instruction and "MISSION" not in gemini.calls[0].instruction


def test_a_character_adds_its_personality_and_its_voice_and_keeps_the_language_rules(learner, gemini):
    body = session(learner, scenario="free", character="jack", language="fr").json()
    assert body["character"]["name"] == "Jack Sparrow" and body["character"]["voice"] == "Puck"
    call = gemini.calls[0]
    assert call.voice == "Puck" and "fictional character Jack Sparrow" in call.instruction
    assert "never quote their lines" in call.instruction and "never claim to be the real person or an actor" in call.instruction and "never imitate a real voice" in call.instruction
    assert "same for the whole conversation" in call.instruction  # the identity stays consistent
    assert "Reply ONLY in French" in call.instruction and "never let the character make you speak anything other than French" in call.instruction


def test_a_quest_sets_the_role_the_character_the_voice_and_the_mission(learner, gemini):
    body = session(learner, quest="village-merchant").json()
    assert body["quest"]["id"] == "village-merchant" and body["quest"]["objectives"] == list(QUEST.objectives)
    assert body["character"]["id"] == "jack" and body["scenario"]["title"] == "Buy something from the merchant"
    call = gemini.calls[0]
    assert call.voice == "Puck" and "MISSION" in call.instruction and "Ask the price" in call.instruction and "a village merchant" in call.instruction
    assert "Do not list or announce the goals" in call.instruction and "Do not end the conversation yourself" in call.instruction


def test_a_quest_works_in_any_catalogue_language_and_uses_the_chosen_language_in_its_rules(learner, gemini):
    for code, name in (("kn", "Kannada"), ("hi", "Hindi"), ("ja", "Japanese")):
        assert session(learner, quest="village-introduce", language=code).status_code == 200
        assert f"Reply ONLY in {name}" in gemini.calls[-1].instruction
        speaking_module.reset_state()


def test_unknown_characters_and_quests_are_refused_without_a_token(learner, gemini):
    assert session(learner, character="nobody").status_code == 404 and session(learner, quest="nowhere").status_code == 404
    assert session(learner, character="Bad Id!").status_code == 422
    assert gemini.calls == []


def test_a_quest_on_an_unsupported_language_is_refused_without_a_token(learner, gemini, session_factory):
    from app.models.language import Language

    with session_factory() as db:
        db.add(Language(code="tlh", name="Klingon", native_name="tlhIngan Hol", is_active=True, sort_order=99))
        db.commit()
    assert session(learner, quest="village-merchant", language="tlh").status_code == 422 and gemini.calls == []


def test_character_sessions_use_the_same_allowance_as_any_other_session(learner, gemini):
    for _ in range(speaking_module.SESSIONS_PER_HOUR):
        assert session(learner, character="hermione").status_code == 200
    assert session(learner, quest="village-merchant").status_code == 429


def test_the_instruction_builder_is_language_agnostic_for_characters_and_quests():
    char = speaking_characters.CHARACTERS["tony"]
    quest = speaking_quests.QUESTS["academy-interview"]
    scenario = SCENARIOS["interview"]
    for language in ("Tamil", "German", "Spanish"):
        text = build_instruction(scenario, language, "English", "B1", character=char, quest=quest)
        assert f"Reply ONLY in {language}" in text and "Tony Stark" in text and "MISSION" in text


# ------------------------------------------------------------------ the quest-aware review
def test_a_quest_is_completed_only_when_every_objective_has_evidence_in_the_transcript(learner, llm):
    body = review(learner).json()
    s = body["summary"]
    assert s["quest_completed"] is True and [o["met"] for o in s["objectives"]] == [True, True, True]
    assert [o["text"] for o in s["objectives"]] == list(QUEST.objectives)  # our wording, never the model's
    assert body["next_activity"] == {"kind": "quest", "quest_id": "village-directions"}  # the next quest on the map
    prompt = llm.model.calls[0].prompt
    assert "Quest: Buy something from the merchant" in prompt and "1. Ask for an item" in prompt and "Success means:" in prompt


def test_an_invented_quote_does_not_complete_a_quest(learner, llm):
    llm.model = FakeLLM({**BASE, "objectives": [{"met": True, "evidence": "I would like to buy the golden sword"}] * 3})
    s = review(learner).json()["summary"]
    assert s["quest_completed"] is False and [o["met"] for o in s["objectives"]] == [False, False, False]
    assert all(o["evidence"] == "" for o in s["objectives"])


def test_the_tutors_words_are_not_evidence(learner, llm):
    llm.model = FakeLLM({**BASE, "objectives": [{"met": True, "evidence": "Willkommen Was möchten Sie"}] * 3})
    assert review(learner).json()["summary"]["quest_completed"] is False


def test_some_objectives_met_is_not_completion_and_suggests_a_retry(learner, llm):
    llm.model = FakeLLM({**BASE, "objectives": [ALL_MET[0], {"met": False, "evidence": ""}, ALL_MET[2]]})
    body = review(learner).json()
    assert [o["met"] for o in body["summary"]["objectives"]] == [True, False, True] and body["summary"]["quest_completed"] is False
    assert body["next_activity"] == {"kind": "retry-quest", "quest_id": "village-merchant"}


def test_speaking_for_a_long_time_does_not_complete_a_quest(learner, llm):
    llm.model = FakeLLM({**BASE, "objectives": [{"met": False, "evidence": ""}] * 3})
    assert review(learner, duration_seconds=3600).json()["summary"]["quest_completed"] is False


def test_too_few_spoken_turns_cannot_complete_a_quest(learner, llm):
    few = [TURNS[0], {"speaker": "learner", "text": "Ich möchte einen Apfel. Wie viel kostet das? Danke, ich nehme ihn"}]
    assert review(learner, turns=few).json()["summary"]["quest_completed"] is False  # one turn, however full


def test_missing_or_malformed_objectives_from_the_model_count_as_not_met(learner, llm):
    for bad in ([], "nope", [1, 2], [{"met": "yes", "evidence": "Ich möchte einen Apfel"}]):
        llm.model = FakeLLM({**BASE, "objectives": bad})
        assert review(learner).json()["summary"]["quest_completed"] is False


def test_a_session_with_no_learner_speech_does_not_call_the_model_and_completes_nothing(learner, llm):
    body = review(learner, turns=[TURNS[0]]).json()
    assert llm.model.calls == [] and body["summary"]["quest_completed"] is False
    assert [o["met"] for o in body["summary"]["objectives"]] == [False, False, False]
    assert body["next_activity"] == {"kind": "retry-quest", "quest_id": "village-merchant"}


def test_a_free_conversation_has_no_quest_result_and_gets_a_next_step_from_the_level(learner, llm):
    llm.model = FakeLLM({**BASE, "corrections": []})
    body = review(learner, quest=None).json()
    assert body["summary"]["quest_completed"] is None and body["summary"]["objectives"] == []
    assert body["next_activity"] == {"kind": "quest", "quest_id": "village-introduce"}  # level A1: the first quest of the Village
    llm.model = FakeLLM({**BASE, "corrections": [{"original": "a", "better": "b", "explanation": "c"}]})
    assert review(learner, quest=None).json()["next_activity"] == {"kind": "practice", "quest_id": None}


def test_corrections_carry_a_category_and_an_example_and_the_review_has_vocabulary_and_fluency(learner, llm):
    llm.model = FakeLLM({
        **BASE, "objectives": ALL_MET,
        "corrections": [{"original": "Ich habe Hunger sehr", "better": "Ich habe sehr Hunger", "explanation": "Word order.", "category": "word order", "example": "Ich habe sehr Durst."}],
        "vocabulary_used": ["Apfel", "kostet"], "new_vocabulary": [{"text": "bezahlen", "meaning": "to pay"}],
        "fluency": "You answered in short, clear sentences.", "comprehension": "You answered the merchant's questions.",
    })
    s = review(learner).json()["summary"]
    assert s["corrections"][0]["category"] == "word order" and s["corrections"][0]["example"] == "Ich habe sehr Durst."
    assert s["vocabulary_used"] == ["Apfel", "kostet"] and s["new_vocabulary"][0]["text"] == "bezahlen"
    assert s["fluency"].startswith("You answered") and s["comprehension"]


def test_the_review_never_scores_pronunciation_and_the_prompt_forbids_claiming_to_have_heard_audio(learner, llm):
    body = review(learner).json()
    assert body["pronunciation"] is None and "Pronunciation is not scored" in body["note"]
    assert "never mention pronunciation, accent or audio" in llm.model.calls[0].system


def test_unknown_quest_or_character_in_a_review_is_a_404_and_the_model_is_not_called(learner, llm):
    assert review(learner, quest="nowhere").status_code == 404 and review(learner, quest=None, character="nobody").status_code == 404
    assert llm.model.calls == []


def test_a_failing_model_still_returns_the_counts_and_a_next_step_is_not_invented(learner, llm, caplog):
    llm.model = FakeLLM(error=FeedbackUnavailable("main model: model returned HTTP 503"))
    with caplog.at_level(logging.DEBUG):
        body = review(learner).json()
    assert body["available"] is False and body["summary"] is None and body["next_activity"] is None and body["learner_turns"] == 3
    assert "Apfel" not in caplog.text  # never the transcript in the log


def test_the_review_cannot_change_xp_streaks_or_progress(learner, llm):
    before = (learner.get("/dashboard").json()["stats"], learner.get("/progress").json())
    review(learner)
    assert (learner.get("/dashboard").json()["stats"], learner.get("/progress").json()) == before  # the reward is configuration only


# ------------------------------------------------------------------ the evidence check on its own
@pytest.mark.parametrize("evidence, expected", [
    ("Ich möchte einen Apfel", True), ("ich möchte einen apfel!", True), ("Ich möchte Apfel", True), ("", False), ("   ", False),
    ("something never said", False), ("Willkommen", False),
])
def test_evidence_must_be_found_in_what_the_learner_said(evidence, expected):
    assert evidence_in_transcript(evidence, ["Ich möchte einen Apfel", "Wie viel kostet das?"]) is expected


def test_assess_quest_uses_our_objective_text_and_ignores_extra_model_entries():
    results, done = assess_quest(QUEST, ALL_MET + [{"met": True, "evidence": "x"}], [t["text"] for t in TURNS if t["speaker"] == "learner"])
    assert [r.text for r in results] == list(QUEST.objectives) and done is True


def test_next_quest_follows_map_order_and_the_last_quest_has_none():
    assert speaking_quests.next_quest_after("village-prices") == "harbour-hotel"
    assert speaking_quests.next_quest_after("citadel-unexpected") is None


def test_the_four_famous_characters_have_their_topics_difficulty_and_a_general_purpose_voice(learner):
    by = {c["id"]: c for c in learner.get("/speaking/adventure").json()["characters"]}
    assert set(by) == {"sherlock", "hermione", "jack", "tony"}
    assert by["sherlock"]["topics"] == ["Mystery solving", "Reasoning", "Asking questions", "Storytelling"] and (by["sherlock"]["min_level"], by["sherlock"]["max_level"]) == ("B1", "C2")
    assert by["hermione"]["topics"] == ["Grammar", "Vocabulary", "Education", "Explanations"] and (by["hermione"]["min_level"], by["hermione"]["max_level"]) == ("A1", "C2")
    assert by["jack"]["topics"] == ["Everyday conversations", "Travel", "Storytelling", "Humour"] and (by["jack"]["min_level"], by["jack"]["max_level"]) == ("A1", "C2")
    assert by["tony"]["topics"] == ["Technology", "Interviews", "Business", "Innovation", "Advanced discussions"] and (by["tony"]["min_level"], by["tony"]["max_level"]) == ("B1", "C2")
    assert all(c["voice"] in {"Charon", "Leda", "Puck", "Orus"} for c in by.values())  # prebuilt general-purpose voices, never an actor's voice


def test_every_quest_is_played_by_a_character_that_exists_and_each_character_has_quests(learner):
    quests = [q for loc in learner.get("/speaking/adventure").json()["locations"] for q in loc["quests"]]
    assert {q["character_id"] for q in quests} == {"sherlock", "hermione", "jack", "tony"}


def test_quest_text_never_names_a_character_because_the_cast_is_chosen_separately():
    names = [w for c in speaking_characters.CHARACTERS.values() for w in c.name.split()] + ["Mira", "Orion", "Aria", "Rowan"]
    for q in speaking_quests.QUESTS.values():
        text = " ".join([q.title, q.description, q.role, q.setting, q.opening, *q.objectives, *q.hints])
        assert not [n for n in names if n in text], q.id
