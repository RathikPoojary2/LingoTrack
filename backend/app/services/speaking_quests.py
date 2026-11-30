"""The Adventure Map: five locations and the guided speaking quests in them.

Static definitions only (nothing here is learner-specific and nothing is stored). A quest is a conversational mission: the character plays
a role, the learner works towards objectives through natural talk, and after the session the objectives are assessed from the transcript
(see speaking_feedback.py). A quest is never "complete" because time passed.

Quests are language-agnostic. `vocabulary_topics` name the themes to practise, not words: the actual words depend on the speaking language
and come from the live conversation and the end-of-session review. Difficulty uses CEFR levels, the same scale as the learner's own level;
a location suggests a level range but nothing is locked, so it never conflicts with the learner's proficiency data.
"""
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Location:
    id: str
    name: str
    tagline: str
    description: str
    level_from: str
    level_to: str
    order: int


@dataclass(frozen=True)
class Quest:
    id: str
    location: str
    title: str
    description: str
    level: str  # the CEFR level the quest is pitched at
    character: str
    scenario: str  # a topic id from speaking_scenarios.SCENARIOS
    role: str  # who the AI plays in this quest (in addition to the character's own personality)
    setting: str
    opening: str
    objectives: tuple[str, ...]
    completion: str  # what counts as success, in plain words
    vocabulary_topics: tuple[str, ...]
    hints: tuple[str, ...] = field(default_factory=tuple)
    reward_xp: int = 20  # reward configuration; awarding it needs the (not yet approved) speaking storage
    min_learner_turns: int = 3  # a quest cannot be completed with fewer spoken turns than this


LOCATIONS: dict[str, Location] = {
    "village": Location("village", "Whispering Village", "Where every journey begins", "A sleepy village of market stalls and warm kitchens. Everyday words and first conversations.", "A1", "A2", 1),
    "harbour": Location("harbour", "Traveller's Harbour", "Tickets, rooms and open seas", "A busy harbour of ships, hotels and ticket offices. Get around and handle travel.", "A2", "B1", 2),
    "academy": Location("academy", "Royal Academy", "Speak with confidence", "A grand academy of interviews, projects and opinions. Talk about work and ideas.", "B1", "B2", 3),
    "forest": Location("forest", "Enchanted Forest", "Stories among the trees", "A glowing forest full of mysteries. Tell stories, describe places and follow the plot.", "B2", "C1", 4),
    "citadel": Location("citadel", "Dragon's Citadel", "The final challenge", "A mountain fortress where debates are won. Argue, negotiate and explain complex ideas.", "C1", "C2", 5),
}

_Q = Quest
QUESTS: dict[str, Quest] = {q.id: q for q in (
    # ---- Whispering Village (A1-A2)
    _Q("village-introduce", "village", "Introduce yourself", "Meet a new friend at the village fountain and tell them about yourself.", "A1", "hermione", "introduce",
       "a friendly villager meeting the learner for the first time", "introductions at the village fountain", "Greet the learner and say your own made-up name.",
       ("Say your name", "Say where you are from", "Say one thing you like"), "The learner gives their name, where they are from and one thing they like.",
       ("greetings", "names", "countries and places", "likes and hobbies"), ("Start with a greeting, then your name.", "Try: 'I am from ...'.")),
    _Q("village-merchant", "village", "Buy something from the merchant", "Choose an item at a market stall and agree a fair price.", "A1", "jack", "shopping",
       "a village merchant selling food and small goods at a market stall", "buying an item: asking what it is, its price, and paying", "Welcome the learner to the stall and ask what they would like.",
       ("Ask for an item", "Ask the price", "Agree to buy or say no politely"), "The learner asks for an item, asks how much it costs, and decides to buy it or politely declines.",
       ("food and goods", "numbers and prices", "polite requests"), ("Point at something and ask 'How much is this?'.", "Say thank you when you finish.")),
    _Q("village-directions", "village", "Ask for directions", "You are lost in the village. Find the well, the bakery and the inn.", "A1", "hermione", "travel",
       "a helpful villager who knows every path", "asking for and following simple directions around the village", "Greet the learner, who looks lost, and ask where they want to go.",
       ("Say where you want to go", "Ask how to get there", "Repeat the directions back"), "The learner names a place, asks the way, and repeats the directions to check them.",
       ("places in town", "left, right and straight", "polite questions"), ("Ask 'Where is the ...?'.", "Repeat the directions to be sure you understood.")),
    _Q("village-food", "village", "Order food", "Hungry travellers fill the village inn. Order a meal and a drink.", "A1", "jack", "restaurant",
       "an innkeeper serving meals to travellers", "ordering a meal and a drink and asking for the bill", "Welcome the learner to the inn and ask what they would like to eat.",
       ("Order a dish", "Order a drink", "Ask for the bill"), "The learner orders food and a drink and asks for the bill.",
       ("food and drink", "I would like...", "paying"), ("Say 'I would like ...'.", "At the end, ask for the bill.")),
    _Q("village-prices", "village", "Ask about prices", "Compare goods at the market and ask what things cost.", "A2", "jack", "shopping",
       "a market merchant with many goods and fair prices", "asking about prices, quantities and making a choice between two items", "Greet the learner and point out two items on your stall.",
       ("Ask the price of two items", "Compare the two", "Choose one and say why"), "The learner asks about two prices, compares them and chooses one with a reason.",
       ("numbers", "bigger and cheaper", "choosing and reasons"), ("Ask about both items.", "Say which is cheaper or better.")),
    # ---- Traveller's Harbour (A2-B1)
    _Q("harbour-hotel", "harbour", "Book a hotel room", "Find a room at the harbour hotel for the right nights and the right price.", "A2", "jack", "travel",
       "a hotel receptionist at a harbour hotel", "booking a room: dates, number of people, price and extras", "Welcome the learner and ask how you can help.",
       ("Say how many nights", "Say how many people", "Ask about the price or breakfast"), "The learner books a room by giving the nights and guests and asking about price or breakfast.",
       ("dates and nights", "rooms and prices", "polite requests"), ("Say the dates first.", "Ask whether breakfast is included.")),
    _Q("harbour-transport", "harbour", "Ask about transport", "Work out how to reach the capital by boat, bus or train.", "A2", "jack", "travel",
       "a helpful harbour guide who knows every timetable", "asking about transport options, times and which is best", "Greet the learner and ask where they want to travel.",
       ("Say where you are going", "Ask about times", "Choose a way to travel"), "The learner names a destination, asks about times and chooses a way to travel.",
       ("transport", "times and timetables", "choosing"), ("Ask 'What time does the next boat leave?'.",)),
    _Q("harbour-ticket", "harbour", "Purchase a ticket", "Buy a ticket at the harbour office, paying and checking the details.", "B1", "jack", "travel",
       "a ticket-office clerk at the harbour", "buying a ticket: destination, date, type of ticket and payment", "Greet the learner and ask where they would like to go.",
       ("Ask for a ticket to a destination", "Choose the date and ticket type", "Check the price and pay"), "The learner buys a ticket, giving destination, date and type, and confirms the price.",
       ("tickets", "dates and times", "paying"), ("Say the destination and the date.", "Confirm the price before paying.")),
    _Q("harbour-problem", "harbour", "Explain a travel problem", "Your luggage is missing! Explain what happened and ask for help.", "B1", "sherlock", "travel",
       "a lost-property officer at the harbour who wants to help", "reporting a travel problem such as lost luggage or a missed boat and asking for help", "Greet the learner and ask what the problem is.",
       ("Explain what happened", "Describe the missing item", "Say what help you need"), "The learner explains the problem, describes the item and says what help they need.",
       ("describing objects", "past events", "asking for help"), ("Say what happened first.", "Describe colour, size and what is inside.")),
    # ---- Royal Academy (B1-B2)
    _Q("academy-interview", "academy", "Attend an interview", "An interviewer questions you for a place at the Academy.", "B1", "tony", "interview",
       "an academy interviewer", "a formal interview about the learner's background and goals", "Welcome the learner to the interview and ask them to introduce themselves.",
       ("Introduce yourself", "Explain why you want the place", "Answer a follow-up question"), "The learner introduces themselves, gives a reason and answers a follow-up question in detail.",
       ("education and work", "reasons and goals", "formal language"), ("Give a reason with 'because'.", "Add one detail to every answer.")),
    _Q("academy-experience", "academy", "Introduce your experience", "Describe what you have done, studied or worked on.", "B1", "tony", "interview",
       "an academy examiner who wants to hear about experience", "describing past experience, skills and achievements", "Ask the learner about something they have done that they are proud of.",
       ("Describe one experience", "Say what you learned", "Name a skill you have"), "The learner describes an experience, what they learned and a skill they have.",
       ("past experience", "skills", "achievements"), ("Use the past tense.", "Say what you learned from it.")),
    _Q("academy-project", "academy", "Explain a project", "Walk the council through a project: the goal, the steps and the result.", "B2", "tony", "workplace",
       "a council member who wants a clear project explanation", "explaining a project: its goal, the steps, problems and results", "Ask the learner to explain a project they know well.",
       ("State the goal", "Explain the main steps", "Say what the result was"), "The learner states a goal, explains the steps and gives the result.",
       ("project vocabulary", "sequencing", "results"), ("Use 'first', 'then', 'finally'.",)),
    _Q("academy-opinion", "academy", "Present an opinion", "Share and defend your opinion on a topic in front of the Academy.", "B2", "hermione", "daily",
       "a thoughtful academy scholar who invites the learner's view", "giving and supporting an opinion on an everyday or social topic", "Offer a topic and ask the learner what they think.",
       ("State your opinion", "Give two reasons", "Respond to a different view"), "The learner states an opinion, gives two reasons and responds to a different view.",
       ("opinions", "reasons and examples", "agreeing and disagreeing"), ("Start with 'I think that...'.", "Give two reasons.")),
    # ---- Enchanted Forest (B2-C1)
    _Q("forest-story", "forest", "Tell a story", "Tell the forest spirits a story about something that happened to you.", "B2", "jack", "free",
       "a forest storyteller who listens closely", "the learner telling a story with a beginning, a middle and an end", "Invite the learner to tell you a story and ask how it begins.",
       ("Set the scene", "Tell what happened in order", "Give an ending"), "The learner sets a scene, tells events in order and gives an ending.",
       ("narrative tenses", "time expressions", "feelings"), ("Say where and when it happened.", "Use 'suddenly' and 'afterwards'.")),
    _Q("forest-place", "forest", "Describe a mysterious place", "Describe a place so well that the spirits can see it.", "B2", "sherlock", "free",
       "a curious forest spirit who has never seen the place the learner describes", "describing a place in detail: what it looks like, sounds like and feels like", "Ask the learner to describe a place that feels magical or mysterious.",
       ("Say where it is", "Describe what you see and hear", "Explain how it makes you feel"), "The learner describes the place, the senses it evokes and their feelings.",
       ("adjectives", "senses", "places"), ("Describe sights and sounds.", "Say how the place makes you feel.")),
    _Q("forest-problem", "forest", "Explain a problem", "A forest creature is in trouble. Explain the problem and propose a plan.", "C1", "sherlock", "free",
       "a forest elder facing a difficulty", "explaining a complex problem and proposing practical solutions", "Describe a problem in the forest and ask the learner for advice.",
       ("Explain the causes", "Propose a solution", "Anticipate a difficulty"), "The learner explains causes, proposes a solution and anticipates one difficulty.",
       ("cause and effect", "advice and suggestions", "conditionals"), ("Use 'if we ..., then ...'.",)),
    _Q("forest-interactive", "forest", "Continue an interactive story", "The tale branches: decide what happens next, again and again.", "C1", "jack", "free",
       "a narrator guiding an interactive story where the learner decides what happens", "an interactive story: the narrator sets a scene and the learner chooses actions and explains why", "Set the opening scene in two sentences and ask the learner what they do.",
       ("Make a decision", "Explain your reasoning", "Continue the story for three turns"), "The learner makes decisions, explains reasons, and keeps the story going for at least three turns.",
       ("narrative", "decisions", "imagination"), ("Say what you do and why.",)),
    # ---- Dragon's Citadel (C1-C2)
    _Q("citadel-debate", "citadel", "Debate a topic", "Face the Dragon Council in a debate and defend your position.", "C1", "tony", "interview",
       "a sharp debate opponent who disagrees respectfully", "debating a topic: taking a position, defending it with evidence and responding to counter-arguments", "Announce a debate topic and ask the learner to take a position.",
       ("Take a clear position", "Support it with evidence", "Answer a counter-argument"), "The learner takes a position, supports it with evidence and answers a counter-argument.",
       ("argument vocabulary", "evidence and examples", "concession and rebuttal"), ("Open with your position.", "Answer the counter-argument directly.")),
    _Q("citadel-negotiate", "citadel", "Negotiate a solution", "Two guilds are at odds. Negotiate a compromise both accept.", "C1", "tony", "workplace",
       "a guild representative who wants the best deal and will compromise for a fair one", "negotiating: stating needs, offering concessions and agreeing terms", "State your guild's demand and ask what the learner proposes.",
       ("State your needs", "Offer a concession", "Reach an agreement"), "The learner states their needs, offers a concession and reaches an agreement.",
       ("negotiation phrases", "concessions", "agreement"), ("Offer something in return.",)),
    _Q("citadel-idea", "citadel", "Explain a complex idea", "Explain something complicated so clearly that the dragon understands.", "C2", "hermione", "free",
       "a clever dragon who asks probing questions", "explaining a complex idea clearly, with examples and answers to questions", "Ask the learner to pick an idea they know well and explain it.",
       ("Define the idea clearly", "Give an example", "Answer a clarifying question"), "The learner defines the idea, gives an example and answers a clarifying question.",
       ("abstract vocabulary", "examples and analogies", "clarifying"), ("Use an everyday example.",)),
    _Q("citadel-unexpected", "citadel", "Handle an unexpected situation", "Something goes wrong at the Citadel gates. Stay calm and talk your way through.", "C2", "sherlock", "free",
       "a gate captain facing an unexpected incident who needs the learner's help", "dealing with an unexpected situation: staying calm, asking questions and deciding quickly", "Announce a sudden problem at the gates and ask the learner what they will do.",
       ("Ask clarifying questions", "Decide what to do", "Explain the decision"), "The learner asks questions, makes a decision and explains it.",
       ("crisis vocabulary", "decisions", "justifying actions"), ("Ask questions before you decide.",)),
)}

LOCATION_IDS = tuple(LOCATIONS)
LEVEL_ORDER = ("A1", "A2", "B1", "B2", "C1", "C2")


def quests_in(location_id: str) -> list[Quest]:
    return [q for q in QUESTS.values() if q.location == location_id]


def recommended_location(level: str) -> str:
    """The location whose level range contains the learner's level (the highest one that starts at or below it)."""
    rank = LEVEL_ORDER.index(level) if level in LEVEL_ORDER else 0
    best = next(iter(LOCATIONS))
    for loc in LOCATIONS.values():
        if LEVEL_ORDER.index(loc.level_from) <= rank:
            best = loc.id
    return best


def next_quest_after(quest_id: str) -> str | None:
    """The quest that follows `quest_id` in map order (the next one in its location, then the first of the next location)."""
    ordered = [q.id for loc in LOCATIONS.values() for q in quests_in(loc.id)]
    i = ordered.index(quest_id)
    return ordered[i + 1] if i + 1 < len(ordered) else None
