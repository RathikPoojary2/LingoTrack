"""Initial German (A1) course content. English meanings only; media references are left empty.

Questions that need audio or pictures (listening, image_selection) are defined but unpublished until
the assets exist. Edit this file and re-run `python -m app.seed.content` to update the content.
"""
from dataclasses import dataclass

from app.services.question_rules import OptionSpec, QuestionSpec


@dataclass(frozen=True)
class VocabSpec:
    word: str
    pronunciation: str
    meaning: str  # English


@dataclass(frozen=True)
class SentenceSpec:
    text: str
    translation: str  # English


@dataclass(frozen=True)
class UnitSpec:
    slug: str
    title: str
    goal: str
    intro: str
    sort_order: int
    vocabulary: tuple[VocabSpec, ...]
    sentences: tuple[SentenceSpec, ...]
    questions: tuple[QuestionSpec, ...]  # sort_order is the position in this tuple, starting at 1


COURSE = {
    "slug": "de-a1",
    "language_code": "de",
    "level": "A1",
    "title": "German for Beginners (A1)",
    "description": "Start with the basics and build a strong foundation in German.",
    "is_published": True,
}

SECTION = {
    "slug": "foundation",
    "title": "Foundation",
    "goal": "Learn the basics needed for simple communication.",
    "sort_order": 1,
    "is_published": True,
}


# --- question builders ---------------------------------------------------------------------------

def choice(prompt, correct, wrong, *, explanation, challenge=False, type="multiple_choice", published=True,
           audio=None, difficulty=1, words=()):
    options = (OptionSpec(correct, is_correct=True), *(OptionSpec(w) for w in wrong))
    return QuestionSpec(type=type, prompt=prompt, options=options, explanation=explanation, is_challenge=challenge,
                        is_published=published, prompt_audio_ref=audio, difficulty=difficulty, words=tuple(words))


def drag_drop(german, correct, distractors, *, explanation, challenge=False, difficulty=1, words=()):
    options = (*(OptionSpec(t, correct_position=i) for i, t in enumerate(correct, 1)), *(OptionSpec(d) for d in distractors))
    return QuestionSpec(type="drag_drop", prompt=german, hint="Translate this sentence into English.", options=options,
                        explanation=explanation, is_challenge=challenge, difficulty=difficulty, words=tuple(words))


def ordering(english, tiles, *, explanation, challenge=False, difficulty=1, words=()):
    options = tuple(OptionSpec(w, correct_position=i) for i, w in enumerate(tiles, 1))
    return QuestionSpec(type="sentence_ordering", prompt=english, hint="Put the German words in order.", options=options,
                        explanation=explanation, is_challenge=challenge, difficulty=difficulty, words=tuple(words))


def blank(german, english, correct, distractors, *, explanation, challenge=False, difficulty=1, words=()):
    options = (*(OptionSpec(t, correct_position=i) for i, t in enumerate(correct, 1)), *(OptionSpec(d) for d in distractors))
    return QuestionSpec(type="fill_blank", prompt=german, hint=english, options=options, explanation=explanation,
                        is_challenge=challenge, difficulty=difficulty, words=tuple(words))


def matching(pairs, *, explanation, challenge=False):
    """The German side of every pair is a vocabulary word the question exercises."""
    options = []
    for i, (german, english) in enumerate(pairs, 1):
        options.append(OptionSpec(german, side="left", match_key=f"pair{i}"))
        options.append(OptionSpec(english, side="right", match_key=f"pair{i}"))
    return QuestionSpec(type="matching", prompt="Match each German word with its meaning.", options=tuple(options),
                        explanation=explanation, is_challenge=challenge, words=tuple(german for german, _ in pairs))


# --- Unit 1: Greetings -------------------------------------------------------------------------------

GREETINGS = UnitSpec(
    slug="greetings",
    title="Greetings",
    goal="Greet people, say goodbye and be polite in German.",
    intro="Learn the words you need to say hello, goodbye, please and thank you.",
    sort_order=1,
    vocabulary=(
        VocabSpec("Hallo", "[haˈloː]", "Hello"),
        VocabSpec("Guten Morgen", "[ˈɡuːtn̩ ˈmɔʁɡn̩]", "Good morning"),
        VocabSpec("Guten Tag", "[ˈɡuːtn̩ taːk]", "Good day"),
        VocabSpec("Guten Abend", "[ˈɡuːtn̩ ˈaːbn̩t]", "Good evening"),
        VocabSpec("Auf Wiedersehen", "[aʊ̯f ˈviːdɐˌzeːən]", "Goodbye"),
        VocabSpec("Tschüss", "[tʃʏs]", "Bye"),
        VocabSpec("Danke", "[ˈdaŋkə]", "Thank you"),
        VocabSpec("Bitte", "[ˈbɪtə]", "Please / You're welcome"),
    ),
    sentences=(
        SentenceSpec("Guten Morgen, Anna!", "Good morning, Anna!"),
        SentenceSpec("Wie geht es dir?", "How are you?"),
        SentenceSpec("Danke, gut!", "Thanks, I'm fine!"),
        SentenceSpec("Auf Wiedersehen, Herr Müller.", "Goodbye, Mr. Müller."),
        SentenceSpec("Bitte schön!", "You're welcome!"),
    ),
    questions=(
        choice('What does "Danke" mean?', "Thank you", ["Please", "Goodbye", "Hello"],
               explanation='"Danke" means "thank you".', words=("Danke",)),
        choice('What does "Auf Wiedersehen" mean?', "Goodbye", ["Good morning", "Good evening", "Please"],
               explanation='"Auf Wiedersehen" is the polite way to say "goodbye".', words=("Auf Wiedersehen",)),
        matching([("Hallo", "Hello"), ("Danke", "Thank you"), ("Tschüss", "Bye"), ("Bitte", "Please")],
                 explanation="Hallo = hello, Danke = thank you, Tschüss = bye, Bitte = please."),
        drag_drop("Guten Morgen, Anna!", ["Good", "morning", "Anna"], ["evening"],
                  explanation='"Guten Morgen" means "good morning"; "Abend" would be "evening".', words=("Guten Morgen",)),
        ordering("How are you?", ["Wie", "geht", "es", "dir"], challenge=True,
                 explanation='"Wie geht es dir?" is the informal way to ask "How are you?".'),
        blank("Auf ___, Herr Müller.", "Goodbye, Mr. Müller.", ["Wiedersehen"], ["Morgen", "Abend"], challenge=True,
              explanation='"Auf Wiedersehen" means "goodbye".'),
        choice('Which word means "please"?', "Bitte", ["Danke", "Tschüss", "Hallo"], challenge=True,
               explanation='"Bitte" means "please" (and also "you\'re welcome").'),
        choice("It is evening and you meet a friend. What do you say?", "Guten Abend",
               ["Guten Morgen", "Auf Wiedersehen", "Tschüss"], challenge=True,
               explanation='You greet someone in the evening with "Guten Abend".'),
        choice('What does "Guten Tag" mean?', "Good day", ["Good evening", "Good night", "Goodbye"], challenge=True,
               explanation='"Guten Tag" is a general daytime greeting, like "good day" or "hello".'),
        choice("Listen and choose the word you hear.", "Danke", ["Bitte", "Tschüss", "Hallo"], challenge=True,
               type="listening", published=False,
               explanation="Unpublished until the audio file exists."),
        choice('Which German phrase means "good day"?', 'Guten Tag', ['Guten Abend', 'Guten Morgen', 'Auf Wiedersehen'], words=('Guten Tag',),
               explanation='"Guten Tag" means "good day".'),
        choice('Which German phrase means "good evening"?', 'Guten Abend', ['Guten Tag', 'Guten Morgen', 'Tschüss'], words=('Guten Abend',),
               explanation='"Guten Abend" means "good evening".'),
    ),
)


# --- Unit 2: Introductions ---------------------------------------------------------------------------

INTRODUCTIONS = UnitSpec(
    slug="introductions",
    title="Introductions",
    goal="Say your name, where you come from and where you live.",
    intro="Learn to introduce yourself and ask someone's name and origin.",
    sort_order=2,
    vocabulary=(
        VocabSpec("ich", "[ɪç]", "I"),
        VocabSpec("du", "[duː]", "you (informal)"),
        VocabSpec("Name", "[ˈnaːmə]", "name"),
        VocabSpec("heißen", "[ˈhaɪ̯sn̩]", "to be called"),
        VocabSpec("kommen", "[ˈkɔmən]", "to come"),
        VocabSpec("wohnen", "[ˈvoːnən]", "to live"),
        VocabSpec("aus", "[aʊ̯s]", "from / out of"),
        VocabSpec("bin", "[bɪn]", "am (as in \"I am\")"),
    ),
    sentences=(
        SentenceSpec("Ich heiße Anna.", "My name is Anna."),
        SentenceSpec("Wie heißt du?", "What is your name?"),
        SentenceSpec("Ich komme aus Indien.", "I come from India."),
        SentenceSpec("Woher kommst du?", "Where are you from?"),
        SentenceSpec("Ich wohne in Berlin.", "I live in Berlin."),
        SentenceSpec("Ich bin Student.", "I am a student."),
    ),
    questions=(
        choice('What does "heißen" mean?', "to be called", ["to live", "to come", "to thank"],
               explanation='"heißen" means "to be called", as in "Ich heiße Anna".', words=("heißen",)),
        choice('What does "ich" mean?', "I", ["you", "he", "we"], explanation='"ich" means "I".', words=("ich",)),
        matching([("ich", "I"), ("du", "you (informal)"), ("Name", "name"), ("wohnen", "to live")],
                 explanation="ich = I, du = you (informal), Name = name, wohnen = to live."),
        drag_drop("Ich heiße Anna.", ["My", "name", "is", "Anna"], ["am"],
                  explanation='"Ich heiße Anna" literally means "I am called Anna", which is how you say "My name is Anna".',
                  words=("ich", "heißen")),
        ordering("What is your name?", ["Wie", "heißt", "du"], challenge=True,
                 explanation='"Wie heißt du?" literally asks "How are you called?".'),
        blank("Ich ___ Student.", "I am a student.", ["bin"], ["bist", "sind", "ist"], challenge=True,
              explanation='With "ich" the verb "sein" becomes "bin": "Ich bin Student".'),
        blank("Woher ___ du?", "Where are you from?", ["kommst"], ["komme", "kommen", "kommt"], challenge=True,
              explanation='With "du" the verb ends in -st: "du kommst".'),
        drag_drop("Ich komme aus Indien.", ["I", "come", "from", "India"], ["live"], challenge=True,
                  explanation='"kommen aus" means "to come from".'),
        choice('How do you say "I live in Berlin"?', "Ich wohne in Berlin",
               ["Ich komme aus Berlin", "Ich heiße Berlin", "Du wohnst in Berlin"], challenge=True,
               explanation='"wohnen" means "to live", so "Ich wohne in Berlin" means "I live in Berlin".'),
        choice("Listen and choose the sentence you hear.", "Ich heiße Anna.",
               ["Ich wohne in Berlin.", "Ich komme aus Indien.", "Wie heißt du?"], challenge=True,
               type="listening", published=False, explanation="Unpublished until the audio file exists."),
        choice('What does "kommen" mean?', 'to come', ['to live', 'to be called', 'to thank'], words=('kommen',),
               explanation='"kommen" means "to come".'),
        choice('What does "aus" mean?', 'from / out of', ['in', 'with', 'for'], words=('aus',),
               explanation='"aus" means "from" or "out of".'),
        choice('Which word means "am" in "I am"?', 'bin', ['bist', 'sind', 'ist'], words=('bin',),
               explanation='"bin" is the form of "sein" used with "ich".'),
        # Grammar practice (verb endings). Reviewed against the unit's vocabulary: only forms of heissen, wohnen, kommen.
        blank("Ich ___ Anna.", "My name is Anna.", ["heiße"], ["heißt", "heißen"], words=("ich", "heißen"), difficulty=2,
              explanation='With "ich" the verb "heißen" becomes "heiße": "Ich heiße Anna".'),
        blank("Ich ___ in Berlin.", "I live in Berlin.", ["wohne"], ["wohnst", "wohnen"], words=("ich", "wohnen"), difficulty=2,
              explanation='With "ich" the verb "wohnen" ends in -e: "Ich wohne in Berlin".'),
        blank("Du ___ aus Indien.", "You come from India.", ["kommst"], ["komme", "kommen"], words=("du", "kommen", "aus"), difficulty=2,
              explanation='With "du" the verb "kommen" ends in -st: "Du kommst aus Indien".'),
    ),
)


# --- Unit 3: People and Family -----------------------------------------------------------------------

FAMILY = UnitSpec(
    slug="people-and-family",
    title="People and Family",
    goal="Name family members and introduce the people close to you.",
    intro="Learn the words for your family and friends, and how to say \"my\" in German.",
    sort_order=3,
    vocabulary=(
        VocabSpec("Familie", "[faˈmiːli̯ə]", "family"),
        VocabSpec("Vater", "[ˈfaːtɐ]", "father"),
        VocabSpec("Mutter", "[ˈmʊtɐ]", "mother"),
        VocabSpec("Bruder", "[ˈbʁuːdɐ]", "brother"),
        VocabSpec("Schwester", "[ˈʃvɛstɐ]", "sister"),
        VocabSpec("Mann", "[man]", "man"),
        VocabSpec("Frau", "[fʁaʊ̯]", "woman"),
        VocabSpec("Kind", "[kɪnt]", "child"),
        VocabSpec("Freund", "[fʁɔɪ̯nt]", "friend (male)"),
    ),
    sentences=(
        SentenceSpec("Das ist mein Vater.", "This is my father."),
        SentenceSpec("Das ist meine Familie.", "This is my family."),
        SentenceSpec("Meine Mutter ist Lehrerin.", "My mother is a teacher."),
        SentenceSpec("Mein Bruder heißt Max.", "My brother is called Max."),
        SentenceSpec("Das ist meine Schwester.", "This is my sister."),
    ),
    questions=(
        choice('What does "Vater" mean?', "father", ["brother", "mother", "friend"],
               explanation='"Vater" means "father".', words=("Vater",)),
        matching([("Vater", "Father"), ("Mutter", "Mother"), ("Bruder", "Brother"), ("Schwester", "Sister")],
                 explanation="Vater = father, Mutter = mother, Bruder = brother, Schwester = sister."),
        ordering("This is my father.", ["Das", "ist", "mein", "Vater"],
                 explanation='"Das ist mein Vater." means "This is my father."', words=("Vater",)),
        choice('Which word means "sister"?', "Schwester", ["Bruder", "Mutter", "Kind"],
               explanation='"Schwester" means "sister".', words=("Schwester",)),
        ordering("This is my sister.", ["Das", "ist", "meine", "Schwester"], challenge=True,
                 explanation='"Schwester" is feminine, so "my" becomes "meine".'),
        drag_drop("Meine Mutter ist Lehrerin.", ["My", "mother", "is", "a", "teacher"], ["brother"], challenge=True,
                  explanation='"Lehrerin" is a female teacher, and "Mutter" means "mother".'),
        blank("Das ist ___ Vater.", "This is my father.", ["mein"], ["meine", "meinen"], challenge=True,
              explanation='"Vater" is masculine, so "my" is "mein".'),
        blank("Das ist ___ Familie.", "This is my family.", ["meine"], ["mein", "meinen"], challenge=True,
              explanation='"Familie" is feminine, so "my" is "meine".'),
        choice('Which sentence means "My brother is called Max"?', "Mein Bruder heißt Max.",
               ["Meine Schwester heißt Max.", "Mein Vater heißt Max.", "Ich heiße Max."], challenge=True,
               explanation='"Bruder" means "brother", so "Mein Bruder heißt Max."'),
        choice('Which picture shows "Mutter"?', "Mother", ["Father", "Brother", "Sister"],
               type="image_selection", published=False,
               explanation="Unpublished until the pictures exist."),
        choice("Listen and choose the word you hear.", "Vater", ["Bruder", "Schwester", "Mutter"], challenge=True,
               type="listening", published=False, explanation="Unpublished until the audio file exists."),
        choice('What does "Familie" mean?', 'family', ['friend', 'child', 'woman'], words=('Familie',),
               explanation='"Familie" means "family".'),
        choice('What does "Mann" mean?', 'man', ['woman', 'child', 'father'], words=('Mann',),
               explanation='"Mann" means "man".'),
        choice('What does "Frau" mean?', 'woman', ['man', 'mother', 'child'], words=('Frau',),
               explanation='"Frau" means "woman".'),
        choice('What does "Kind" mean?', 'child', ['friend', 'family', 'brother'], words=('Kind',),
               explanation='"Kind" means "child".'),
        choice('What does "Freund" mean?', 'friend', ['family', 'brother', 'child'], words=('Freund',),
               explanation='"Freund" is a male friend.'),
        # Grammar practice (possessives). "Mutter" is feminine (meine), "Bruder" is masculine (mein).
        blank("Das ist ___ Mutter.", "This is my mother.", ["meine"], ["mein", "meinen"], words=("Mutter",), difficulty=2,
              explanation='"Mutter" is feminine, so "my" becomes "meine".'),
        blank("Das ist ___ Bruder.", "This is my brother.", ["mein"], ["meine", "meinen"], words=("Bruder",), difficulty=2,
              explanation='"Bruder" is masculine, so "my" is "mein".'),
    ),
)

UNITS = (GREETINGS, INTRODUCTIONS, FAMILY)
