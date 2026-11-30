"""Curriculum extension for German A1: sections 2 and 3 (seven more units) and the Hindi meanings of every unit.

Design rules (same as content_data.py):
  * English meanings are the base; Hindi (`hi`) meanings are added for every word and sentence. Other interface
    languages fall back to English, which the API marks with `is_fallback`.
  * Every question is validated by `question_rules` and linked to the unit's own vocabulary before anything is written.
  * Fill-in-the-blank sentences are always sentences taught in the same unit, and the English hint makes the answer unique.
  * No audio or picture questions here: nothing in this file depends on media that does not exist yet.
Authored and reviewed by Claude, NOT by a native speaker (see .claude/spec/content-review.md).
"""
from app.seed.content_data import (
    FAMILY,
    GREETINGS,
    INTRODUCTIONS,
    SentenceSpec,
    UnitSpec,
    VocabSpec,
    blank,
    choice,
    drag_drop,
    matching,
    ordering,
)


def mean(word, meaning, wrong, **kw):
    """'What does "word" mean?' with the unit's own meaning as the correct option."""
    return choice(f'What does "{word}" mean?', meaning, wrong, explanation=kw.pop("explanation", f'"{word}" means "{meaning}".'),
                  words=(word,), **kw)


def which(meaning, word, wrong, **kw):
    """'Which word means "meaning"?' with the German word as the correct option."""
    return choice(f'Which word means "{meaning}"?', word, wrong, explanation=kw.pop("explanation", f'"{word}" means "{meaning}".'),
                  words=(word,), **kw)


# --- Unit 4: Numbers -------------------------------------------------------------------------------------

NUMBERS = UnitSpec(
    slug="numbers",
    title="Numbers",
    goal="Count from one to ten and use numbers in short sentences.",
    intro="Learn the numbers one to ten, then use them to say how many, how old and how much.",
    sort_order=1,
    vocabulary=(
        VocabSpec("eins", "[aɪ̯ns]", "one"),
        VocabSpec("zwei", "[t͡svaɪ̯]", "two"),
        VocabSpec("drei", "[dʁaɪ̯]", "three"),
        VocabSpec("vier", "[fiːɐ̯]", "four"),
        VocabSpec("fünf", "[fʏnf]", "five"),
        VocabSpec("sechs", "[zɛks]", "six"),
        VocabSpec("sieben", "[ˈziːbn̩]", "seven"),
        VocabSpec("acht", "[axt]", "eight"),
        VocabSpec("neun", "[nɔɪ̯n]", "nine"),
        VocabSpec("zehn", "[t͡seːn]", "ten"),
    ),
    sentences=(
        SentenceSpec("Ich habe zwei Brüder.", "I have two brothers."),
        SentenceSpec("Wir sind fünf.", "There are five of us."),
        SentenceSpec("Das kostet drei Euro.", "That costs three euros."),
        SentenceSpec("Ich bin zehn Jahre alt.", "I am ten years old."),
        SentenceSpec("Eins, zwei, drei!", "One, two, three!"),
    ),
    questions=(
        mean("zwei", "two", ["one", "three", "four"]),
        mean("sieben", "seven", ["six", "eight", "nine"]),
        mean("neun", "nine", ["five", "ten", "four"]),
        which("ten", "zehn", ["acht", "neun", "zwei"]),
        which("five", "fünf", ["vier", "sechs", "drei"]),
        matching([("eins", "1"), ("zwei", "2"), ("drei", "3"), ("vier", "4")],
                 explanation="eins = 1, zwei = 2, drei = 3, vier = 4."),
        matching([("fünf", "5"), ("sechs", "6"), ("sieben", "7"), ("acht", "8")],
                 explanation="fünf = 5, sechs = 6, sieben = 7, acht = 8."),
        choice("Solve: drei + vier = ?", "sieben", ["sechs", "acht", "fünf"], words=("drei", "vier", "sieben"),
               explanation='3 + 4 = 7, which is "sieben".'),
        choice("Solve: zehn - sechs = ?", "vier", ["drei", "fünf", "zwei"], words=("zehn", "sechs", "vier"),
               explanation='10 - 6 = 4, which is "vier".'),
        drag_drop("Ich habe zwei Brüder.", ["I", "have", "two", "brothers"], ["three"], words=("zwei",),
                  explanation='"zwei" means "two" and "Brüder" is the plural of "Bruder" (brother).'),
        ordering("I have two brothers.", ["Ich", "habe", "zwei", "Brüder"], words=("zwei",),
                 explanation='"Ich habe zwei Brüder." means "I have two brothers."'),
        blank("Wir sind ___.", "There are five of us.", ["fünf"], ["vier", "sechs"], words=("fünf",), difficulty=2,
              explanation='"fünf" means "five": "Wir sind fünf."'),
        blank("Das kostet ___ Euro.", "That costs three euros.", ["drei"], ["zwei", "acht"], words=("drei",), difficulty=2,
              explanation='"drei" means "three": "Das kostet drei Euro."'),
        blank("Ich bin ___ Jahre alt.", "I am ten years old.", ["zehn"], ["neun", "sieben"], words=("zehn",), difficulty=2,
              explanation='"zehn" means "ten": "Ich bin zehn Jahre alt."'),
        ordering("There are five of us.", ["Wir", "sind", "fünf"], challenge=True, words=("fünf",),
                 explanation='"Wir sind fünf." literally says "We are five".'),
        mean("acht", "eight", ["seven", "nine", "six"], challenge=True),
        choice("Solve: eins + eins = ?", "zwei", ["drei", "vier", "eins"], challenge=True, words=("eins", "zwei"),
               explanation='1 + 1 = 2, which is "zwei".'),
        blank("Eins, ___, drei!", "One, two, three!", ["zwei"], ["vier", "fünf"], challenge=True, words=("eins", "zwei", "drei"),
              explanation='"eins, zwei, drei" is "one, two, three".'),
        which("six", "sechs", ["sieben", "fünf", "acht"], challenge=True),
        drag_drop("Das kostet drei Euro.", ["That", "costs", "three", "euros"], ["four"], challenge=True, words=("drei",),
                  explanation='"drei" means "three" and "kostet" means "costs".'),
    ),
)


# --- Unit 5: Food and Drink ------------------------------------------------------------------------------

FOOD = UnitSpec(
    slug="food-and-drink",
    title="Food and Drink",
    goal="Name common food and drinks and say what you eat, drink and would like.",
    intro="Learn everyday food words and the verbs essen and trinken, then order a coffee politely.",
    sort_order=2,
    vocabulary=(
        VocabSpec("Wasser", "[ˈvasɐ]", "water"),
        VocabSpec("Brot", "[bʁoːt]", "bread"),
        VocabSpec("Apfel", "[ˈapfl̩]", "apple"),
        VocabSpec("Milch", "[mɪlç]", "milk"),
        VocabSpec("Kaffee", "[ˈkafe]", "coffee"),
        VocabSpec("Tee", "[teː]", "tea"),
        VocabSpec("Käse", "[ˈkɛːzə]", "cheese"),
        VocabSpec("essen", "[ˈɛsn̩]", "to eat"),
        VocabSpec("trinken", "[ˈtʁɪŋkn̩]", "to drink"),
    ),
    sentences=(
        SentenceSpec("Ich trinke Wasser.", "I drink water."),
        SentenceSpec("Ich esse einen Apfel.", "I eat an apple."),
        SentenceSpec("Ich möchte einen Kaffee, bitte.", "I would like a coffee, please."),
        SentenceSpec("Trinkst du Tee?", "Do you drink tea?"),
        SentenceSpec("Ich mag Käse.", "I like cheese."),
    ),
    questions=(
        mean("Wasser", "water", ["bread", "milk", "tea"]),
        mean("Brot", "bread", ["cheese", "apple", "water"]),
        mean("Apfel", "apple", ["milk", "bread", "coffee"]),
        which("milk", "Milch", ["Wasser", "Tee", "Käse"]),
        which("tea", "Tee", ["Kaffee", "Milch", "Brot"]),
        mean("trinken", "to drink", ["to eat", "to come", "to live"]),
        mean("essen", "to eat", ["to drink", "to come", "to be called"]),
        matching([("Wasser", "water"), ("Brot", "bread"), ("Milch", "milk"), ("Käse", "cheese")],
                 explanation="Wasser = water, Brot = bread, Milch = milk, Käse = cheese."),
        matching([("Apfel", "apple"), ("Kaffee", "coffee"), ("Tee", "tea"), ("trinken", "to drink")],
                 explanation="Apfel = apple, Kaffee = coffee, Tee = tea, trinken = to drink."),
        choice("You are thirsty. What do you say?", "Ich trinke Wasser.",
               ["Ich esse Brot.", "Ich esse einen Apfel.", "Ich esse Käse."], words=("trinken", "Wasser"),
               explanation='"trinken" means "to drink", so "Ich trinke Wasser." fits being thirsty.'),
        drag_drop("Ich möchte einen Kaffee, bitte.", ["I", "would", "like", "a", "coffee", "please"], ["tea"], words=("Kaffee",),
                  explanation='"Kaffee" is coffee; "ich möchte" means "I would like".'),
        ordering("I drink water.", ["Ich", "trinke", "Wasser"], words=("trinken", "Wasser"),
                 explanation='"Ich trinke Wasser." means "I drink water."'),
        blank("Ich ___ Wasser.", "I drink water.", ["trinke"], ["trinkst", "trinken"], words=("trinken", "Wasser"), difficulty=2,
              explanation='With "ich" the verb "trinken" ends in -e: "Ich trinke Wasser".'),
        blank("Ich ___ einen Apfel.", "I eat an apple.", ["esse"], ["isst", "essen"], words=("essen", "Apfel"), difficulty=2,
              explanation='With "ich" the verb "essen" becomes "esse": "Ich esse einen Apfel".'),
        blank("Ich ___ Käse.", "I like cheese.", ["mag"], ["magst", "mögen"], words=("Käse",), difficulty=2,
              explanation='"mögen" means "to like"; with "ich" it becomes "mag": "Ich mag Käse".'),
        mean("Käse", "cheese", ["milk", "bread", "apple"], challenge=True),
        blank("Trinkst ___ Tee?", "Do you drink tea?", ["du"], ["ich", "er"], challenge=True, words=("Tee", "trinken"),
              explanation='With "du" the verb ends in -st: "Trinkst du Tee?"'),
        ordering("Do you drink tea?", ["Trinkst", "du", "Tee"], challenge=True, words=("Tee", "trinken"),
                 explanation='A German question starts with the verb: "Trinkst du Tee?"'),
        which("coffee", "Kaffee", ["Tee", "Milch", "Wasser"], challenge=True),
        blank("Ich ___ einen Kaffee, bitte.", "I would like a coffee, please.", ["möchte"], ["mag", "trinke"], challenge=True,
              words=("Kaffee",), explanation='"Ich möchte ..., bitte." is the polite way to say "I would like ..., please".'),
    ),
)


# --- Unit 6: Around the House ----------------------------------------------------------------------------

HOUSE = UnitSpec(
    slug="around-the-house",
    title="Around the House",
    goal="Name things in your home and say what they are with ein, eine and mein.",
    intro="Learn the words for rooms and furniture, and practise the little words ein, eine, mein and meine.",
    sort_order=3,
    vocabulary=(
        VocabSpec("Haus", "[haʊ̯s]", "house"),
        VocabSpec("Zimmer", "[ˈtsɪmɐ]", "room"),
        VocabSpec("Tisch", "[tɪʃ]", "table"),
        VocabSpec("Stuhl", "[ʃtuːl]", "chair"),
        VocabSpec("Tür", "[tyːɐ̯]", "door"),
        VocabSpec("Fenster", "[ˈfɛnstɐ]", "window"),
        VocabSpec("Bett", "[bɛt]", "bed"),
        VocabSpec("Buch", "[buːx]", "book"),
        VocabSpec("Tasche", "[ˈtaʃə]", "bag"),
    ),
    sentences=(
        SentenceSpec("Das ist ein Tisch.", "This is a table."),
        SentenceSpec("Das ist eine Tür.", "This is a door."),
        SentenceSpec("Das ist mein Haus.", "This is my house."),
        SentenceSpec("Das ist meine Tasche.", "This is my bag."),
        SentenceSpec("Das ist ein Buch.", "This is a book."),
    ),
    questions=(
        mean("Haus", "house", ["room", "door", "bed"]),
        mean("Fenster", "window", ["door", "table", "chair"]),
        mean("Stuhl", "chair", ["table", "bed", "bag"]),
        which("door", "Tür", ["Fenster", "Tisch", "Bett"]),
        which("book", "Buch", ["Tasche", "Stuhl", "Haus"]),
        mean("Bett", "bed", ["chair", "table", "room"]),
        matching([("Haus", "house"), ("Zimmer", "room"), ("Tisch", "table"), ("Stuhl", "chair")],
                 explanation="Haus = house, Zimmer = room, Tisch = table, Stuhl = chair."),
        matching([("Tür", "door"), ("Fenster", "window"), ("Bett", "bed"), ("Buch", "book")],
                 explanation="Tür = door, Fenster = window, Bett = bed, Buch = book."),
        blank("Das ist ___ Tisch.", "This is a table.", ["ein"], ["eine", "einen"], words=("Tisch",), difficulty=2,
              explanation='"Tisch" is masculine, so "a" is "ein".'),
        blank("Das ist ___ Tür.", "This is a door.", ["eine"], ["ein", "einen"], words=("Tür",), difficulty=2,
              explanation='"Tür" is feminine, so "a" becomes "eine".'),
        blank("Das ist ___ Buch.", "This is a book.", ["ein"], ["eine", "einen"], words=("Buch",), difficulty=2,
              explanation='"Buch" is neuter, so "a" is "ein".'),
        blank("Das ist ___ Tasche.", "This is my bag.", ["meine"], ["mein", "meinen"], words=("Tasche",), difficulty=2,
              explanation='"Tasche" is feminine, so "my" becomes "meine".'),
        drag_drop("Das ist ein Tisch.", ["This", "is", "a", "table"], ["chair"], words=("Tisch",),
                  explanation='"Das ist ein Tisch." means "This is a table."'),
        ordering("This is my house.", ["Das", "ist", "mein", "Haus"], words=("Haus",),
                 explanation='"Haus" is neuter, so "my" is "mein": "Das ist mein Haus."'),
        mean("Tasche", "bag", ["book", "room", "door"], challenge=True),
        blank("Das ist ___ Haus.", "This is my house.", ["mein"], ["meine", "meinen"], challenge=True, words=("Haus",),
              explanation='"Haus" is neuter, so "my" is "mein".'),
        ordering("This is a door.", ["Das", "ist", "eine", "Tür"], challenge=True, words=("Tür",),
                 explanation='"Tür" is feminine, so "a" becomes "eine".'),
        which("room", "Zimmer", ["Haus", "Bett", "Stuhl"], challenge=True),
        choice("Which word is something you sit on?", "Stuhl", ["Tür", "Fenster", "Buch"], challenge=True, words=("Stuhl",),
               explanation='"Stuhl" means "chair", the thing you sit on.'),
        drag_drop("Das ist ein Buch.", ["This", "is", "a", "book"], ["table"], challenge=True, words=("Buch",),
                  explanation='"Das ist ein Buch." means "This is a book."'),
    ),
)


# --- Unit 7: Days and Time -------------------------------------------------------------------------------

DAYS = UnitSpec(
    slug="days-and-time",
    title="Days and Time",
    goal="Name the days of the week and say what is today and tomorrow.",
    intro="Learn the seven days of the week plus heute (today) and morgen (tomorrow).",
    sort_order=4,
    vocabulary=(
        VocabSpec("Montag", "[ˈmoːntaːk]", "Monday"),
        VocabSpec("Dienstag", "[ˈdiːnstaːk]", "Tuesday"),
        VocabSpec("Mittwoch", "[ˈmɪtvɔx]", "Wednesday"),
        VocabSpec("Donnerstag", "[ˈdɔnɐstaːk]", "Thursday"),
        VocabSpec("Freitag", "[ˈfʁaɪ̯taːk]", "Friday"),
        VocabSpec("Samstag", "[ˈzamstaːk]", "Saturday"),
        VocabSpec("Sonntag", "[ˈzɔntaːk]", "Sunday"),
        VocabSpec("heute", "[ˈhɔɪ̯tə]", "today"),
        VocabSpec("morgen", "[ˈmɔʁɡn̩]", "tomorrow"),
    ),
    sentences=(
        SentenceSpec("Heute ist Montag.", "Today is Monday."),
        SentenceSpec("Morgen ist Dienstag.", "Tomorrow is Tuesday."),
        SentenceSpec("Heute ist Freitag.", "Today is Friday."),
        SentenceSpec("Morgen ist Samstag.", "Tomorrow is Saturday."),
        SentenceSpec("Heute ist Mittwoch.", "Today is Wednesday."),
    ),
    questions=(
        mean("Montag", "Monday", ["Tuesday", "Sunday", "Friday"]),
        mean("Samstag", "Saturday", ["Sunday", "Friday", "Thursday"]),
        mean("heute", "today", ["tomorrow", "yesterday", "Monday"]),
        mean("morgen", "tomorrow", ["today", "morning", "Sunday"],
             explanation='"morgen" means "tomorrow". With a capital M, "Morgen" is "morning", as in "Guten Morgen".'),
        which("Wednesday", "Mittwoch", ["Donnerstag", "Dienstag", "Montag"]),
        which("Thursday", "Donnerstag", ["Mittwoch", "Freitag", "Sonntag"]),
        matching([("Montag", "Monday"), ("Dienstag", "Tuesday"), ("Mittwoch", "Wednesday"), ("Donnerstag", "Thursday")],
                 explanation="Montag = Monday, Dienstag = Tuesday, Mittwoch = Wednesday, Donnerstag = Thursday."),
        matching([("Freitag", "Friday"), ("Samstag", "Saturday"), ("Sonntag", "Sunday"), ("heute", "today")],
                 explanation="Freitag = Friday, Samstag = Saturday, Sonntag = Sunday, heute = today."),
        choice("Which day comes after Montag?", "Dienstag", ["Sonntag", "Freitag", "Mittwoch"], words=("Montag", "Dienstag"),
               explanation="The week goes Montag, Dienstag, Mittwoch, Donnerstag, Freitag, Samstag, Sonntag."),
        choice("Which day comes before Freitag?", "Donnerstag", ["Samstag", "Mittwoch", "Sonntag"], words=("Freitag", "Donnerstag"),
               explanation="Donnerstag (Thursday) comes right before Freitag (Friday)."),
        choice("Which two days are the weekend?", "Samstag und Sonntag",
               ["Montag und Dienstag", "Mittwoch und Donnerstag", "Freitag und Montag"], words=("Samstag", "Sonntag"),
               explanation='The weekend is Saturday and Sunday: "Samstag und Sonntag".'),
        blank("Heute ist ___.", "Today is Friday.", ["Freitag"], ["Montag", "Sonntag"], words=("heute", "Freitag"), difficulty=2,
              explanation='"Freitag" means "Friday": "Heute ist Freitag."'),
        blank("___ ist Dienstag.", "Tomorrow is Tuesday.", ["Morgen"], ["Heute", "Sonntag"], words=("morgen", "Dienstag"), difficulty=2,
              explanation='"Morgen" at the start of a sentence means "tomorrow": "Morgen ist Dienstag."'),
        ordering("Today is Monday.", ["Heute", "ist", "Montag"], words=("heute", "Montag"),
                 explanation='"Heute ist Montag." means "Today is Monday."'),
        drag_drop("Morgen ist Samstag.", ["Tomorrow", "is", "Saturday"], ["Sunday"], words=("morgen", "Samstag"),
                  explanation='"Morgen ist Samstag." means "Tomorrow is Saturday."'),
        mean("Sonntag", "Sunday", ["Monday", "Saturday", "Friday"], challenge=True),
        blank("Morgen ist ___.", "Tomorrow is Saturday.", ["Samstag"], ["Freitag", "Mittwoch"], challenge=True,
              words=("morgen", "Samstag"), explanation='"Samstag" means "Saturday".'),
        blank("Heute ist ___.", "Today is Wednesday.", ["Mittwoch"], ["Donnerstag", "Dienstag"], challenge=True,
              words=("heute", "Mittwoch"), explanation='"Mittwoch" means "Wednesday".'),
        choice("Today is Donnerstag. What day is tomorrow?", "Freitag", ["Mittwoch", "Samstag", "Montag"], challenge=True,
               words=("Donnerstag", "Freitag", "morgen"), explanation="Freitag (Friday) comes after Donnerstag (Thursday)."),
        ordering("Tomorrow is Tuesday.", ["Morgen", "ist", "Dienstag"], challenge=True, words=("morgen", "Dienstag"),
                 explanation='"Morgen ist Dienstag." means "Tomorrow is Tuesday."'),
    ),
)


# --- Unit 8: Places in Town ------------------------------------------------------------------------------

TOWN = UnitSpec(
    slug="places-in-town",
    title="Places in Town",
    goal="Name places in a town and understand simple directions.",
    intro="Learn the places you meet in a town and the words links, rechts and geradeaus to find your way.",
    sort_order=1,
    vocabulary=(
        VocabSpec("Stadt", "[ʃtat]", "city"),
        VocabSpec("Straße", "[ˈʃtʁaːsə]", "street"),
        VocabSpec("Bahnhof", "[ˈbaːnhoːf]", "train station"),
        VocabSpec("Schule", "[ˈʃuːlə]", "school"),
        VocabSpec("Park", "[paʁk]", "park"),
        VocabSpec("Supermarkt", "[ˈzuːpɐˌmaʁkt]", "supermarket"),
        VocabSpec("links", "[lɪŋks]", "left"),
        VocabSpec("rechts", "[ʁɛçts]", "right"),
        VocabSpec("geradeaus", "[ɡəˌʁaːdəˈʔaʊ̯s]", "straight ahead"),
    ),
    sentences=(
        SentenceSpec("Wo ist der Bahnhof?", "Where is the train station?"),
        SentenceSpec("Der Bahnhof ist links.", "The station is on the left."),
        SentenceSpec("Die Schule ist rechts.", "The school is on the right."),
        SentenceSpec("Gehen Sie geradeaus.", "Go straight ahead."),
        SentenceSpec("Ich wohne in der Stadt.", "I live in the city."),
    ),
    questions=(
        mean("Stadt", "city", ["street", "school", "park"]),
        mean("Bahnhof", "train station", ["supermarket", "school", "city"]),
        mean("Schule", "school", ["park", "street", "city"]),
        mean("links", "left", ["right", "straight ahead", "street"]),
        which("right", "rechts", ["links", "geradeaus", "Park"]),
        which("park", "Park", ["Stadt", "Schule", "Straße"]),
        matching([("Stadt", "city"), ("Straße", "street"), ("Bahnhof", "train station"), ("Schule", "school")],
                 explanation="Stadt = city, Straße = street, Bahnhof = train station, Schule = school."),
        matching([("Park", "park"), ("Supermarkt", "supermarket"), ("links", "left"), ("rechts", "right")],
                 explanation="Park = park, Supermarkt = supermarket, links = left, rechts = right."),
        choice("You want to buy food. Where do you go?", "Supermarkt", ["Schule", "Bahnhof", "Park"], words=("Supermarkt",),
               explanation='You buy food in a "Supermarkt" (supermarket).'),
        choice("You want to take a train. Where do you go?", "Bahnhof", ["Supermarkt", "Schule", "Park"], words=("Bahnhof",),
               explanation='Trains leave from the "Bahnhof" (train station).'),
        blank("Der Bahnhof ist ___.", "The station is on the left.", ["links"], ["rechts", "geradeaus"], words=("Bahnhof", "links"),
              difficulty=2, explanation='"links" means "left": "Der Bahnhof ist links."'),
        blank("Die Schule ist ___.", "The school is on the right.", ["rechts"], ["links", "geradeaus"], words=("Schule", "rechts"),
              difficulty=2, explanation='"rechts" means "right": "Die Schule ist rechts."'),
        blank("Gehen Sie ___.", "Go straight ahead.", ["geradeaus"], ["links", "rechts"], words=("geradeaus",), difficulty=2,
              explanation='"geradeaus" means "straight ahead": "Gehen Sie geradeaus."'),
        ordering("Where is the train station?", ["Wo", "ist", "der", "Bahnhof"], words=("Bahnhof",),
                 explanation='"Wo ist der Bahnhof?" asks "Where is the train station?"'),
        drag_drop("Ich wohne in der Stadt.", ["I", "live", "in", "the", "city"], ["school"], words=("Stadt",),
                  explanation='"Stadt" means "city" and "wohnen" means "to live".'),
        mean("geradeaus", "straight ahead", ["left", "right", "city"], challenge=True),
        ordering("The station is on the left.", ["Der", "Bahnhof", "ist", "links"], challenge=True, words=("Bahnhof", "links"),
                 explanation='"Der Bahnhof ist links." means "The station is on the left."'),
        blank("Ich wohne in der ___.", "I live in the city.", ["Stadt"], ["Schule", "Straße"], challenge=True, words=("Stadt",),
              explanation='"Stadt" means "city".'),
        which("street", "Straße", ["Stadt", "Park", "Schule"], challenge=True),
        choice('How do you say "on the right"?', "rechts", ["links", "geradeaus", "Straße"], challenge=True, words=("rechts",),
               explanation='"rechts" means "right".'),
    ),
)


# --- Unit 9: At the Café ---------------------------------------------------------------------------------

CAFE = UnitSpec(
    slug="at-the-cafe",
    title="At the Café",
    goal="Order a drink, ask for the menu and pay the bill politely.",
    intro="Learn the words you need in a café. Afterwards, practise the real conversation with the speaking partner.",
    sort_order=2,
    vocabulary=(
        VocabSpec("Kellner", "[ˈkɛlnɐ]", "waiter"),
        VocabSpec("Speisekarte", "[ˈʃpaɪ̯zəˌkaʁtə]", "menu"),
        VocabSpec("Rechnung", "[ˈʁɛçnʊŋ]", "bill"),
        VocabSpec("bestellen", "[bəˈʃtɛlən]", "to order"),
        VocabSpec("zahlen", "[ˈtsaːlən]", "to pay"),
        VocabSpec("Euro", "[ˈɔɪ̯ʁo]", "euro"),
        VocabSpec("möchte", "[ˈmœçtə]", "would like"),
        VocabSpec("lecker", "[ˈlɛkɐ]", "delicious"),
        VocabSpec("Entschuldigung", "[ɛntˈʃʊldɪɡʊŋ]", "excuse me"),
    ),
    sentences=(
        SentenceSpec("Die Speisekarte, bitte.", "The menu, please."),
        SentenceSpec("Ich möchte Wasser, bitte.", "I would like water, please."),
        SentenceSpec("Die Rechnung, bitte.", "The bill, please."),
        SentenceSpec("Das ist lecker!", "That is delicious!"),
        SentenceSpec("Entschuldigung, ich möchte zahlen.", "Excuse me, I would like to pay."),
    ),
    questions=(
        mean("Kellner", "waiter", ["menu", "bill", "euro"]),
        mean("Speisekarte", "menu", ["bill", "waiter", "euro"]),
        mean("Rechnung", "bill", ["menu", "waiter", "euro"]),
        mean("bestellen", "to order", ["to pay", "to eat", "to drink"]),
        mean("lecker", "delicious", ["to pay", "menu", "euro"]),
        which("to pay", "zahlen", ["bestellen", "essen", "trinken"]),
        which("excuse me", "Entschuldigung", ["Bitte", "Danke", "Hallo"]),
        matching([("Kellner", "waiter"), ("Speisekarte", "menu"), ("Rechnung", "bill"), ("Euro", "euro")],
                 explanation="Kellner = waiter, Speisekarte = menu, Rechnung = bill, Euro = euro."),
        matching([("bestellen", "to order"), ("zahlen", "to pay"), ("lecker", "delicious"), ("Entschuldigung", "excuse me")],
                 explanation="bestellen = to order, zahlen = to pay, lecker = delicious, Entschuldigung = excuse me."),
        choice("You want to see what food there is. What do you ask for?", "Die Speisekarte, bitte.",
               ["Die Rechnung, bitte.", "Das ist lecker!", "Auf Wiedersehen."], words=("Speisekarte",),
               explanation='"Die Speisekarte, bitte." asks for the menu.'),
        choice("You have finished and want to pay. What do you say?", "Die Rechnung, bitte.",
               ["Die Speisekarte, bitte.", "Das ist lecker!", "Guten Morgen!"], words=("Rechnung",),
               explanation='"Die Rechnung, bitte." asks for the bill.'),
        blank("Die ___, bitte.", "The bill, please.", ["Rechnung"], ["Speisekarte", "Kellner"], words=("Rechnung",), difficulty=2,
              explanation='"Rechnung" means "bill": "Die Rechnung, bitte."'),
        blank("Ich ___ Wasser, bitte.", "I would like water, please.", ["möchte"], ["bin", "heiße"], words=("möchte",), difficulty=2,
              explanation='"möchte" means "would like": "Ich möchte Wasser, bitte."'),
        ordering("The menu, please.", ["Die", "Speisekarte", "bitte"], words=("Speisekarte",),
                 explanation='"Die Speisekarte, bitte." means "The menu, please."'),
        drag_drop("Entschuldigung, ich möchte zahlen.", ["Excuse", "me", "I", "would", "like", "to", "pay"], ["order"],
                  words=("Entschuldigung", "zahlen", "möchte"),
                  explanation='"Entschuldigung" means "excuse me" and "zahlen" means "to pay".'),
        blank("Das ist ___!", "That is delicious!", ["lecker"], ["Euro", "Kellner"], challenge=True, words=("lecker",),
              explanation='"lecker" means "delicious".'),
        ordering("The bill, please.", ["Die", "Rechnung", "bitte"], challenge=True, words=("Rechnung",),
                 explanation='"Die Rechnung, bitte." means "The bill, please."'),
        mean("möchte", "would like", ["am", "to live", "to be called"], challenge=True),
        choice("In Germany you pay with ...", "Euro", ["Kellner", "Speisekarte", "Rechnung"], challenge=True, words=("Euro",),
               explanation='"Euro" is the money used in Germany.'),
        choice("You want the waiter's attention. What do you say first?", "Entschuldigung", ["Tschüss", "Danke", "lecker"],
               challenge=True, words=("Entschuldigung",), explanation='"Entschuldigung" means "excuse me" and gets attention politely.'),
    ),
)


# --- Unit 10: Simple Conversations -----------------------------------------------------------------------

TALK = UnitSpec(
    slug="simple-conversations",
    title="Simple Conversations",
    goal="Answer yes and no, say you do not understand and ask someone to repeat.",
    intro="Learn the small phrases that keep a conversation going when your German is still growing.",
    sort_order=3,
    vocabulary=(
        VocabSpec("ja", "[jaː]", "yes"),
        VocabSpec("nein", "[naɪ̯n]", "no"),
        VocabSpec("gut", "[ɡuːt]", "good"),
        VocabSpec("nicht", "[nɪçt]", "not"),
        VocabSpec("sprechen", "[ˈʃpʁɛçn̩]", "to speak"),
        VocabSpec("Deutsch", "[dɔɪ̯t͡ʃ]", "German"),
        VocabSpec("verstehen", "[fɛɐ̯ˈʃteːən]", "to understand"),
        VocabSpec("Wie bitte", "[viː ˈbɪtə]", "pardon?"),
        VocabSpec("noch einmal", "[nɔx ˈaɪ̯nmaːl]", "once more"),
    ),
    sentences=(
        SentenceSpec("Sprechen Sie Deutsch?", "Do you speak German?"),
        SentenceSpec("Ja, ich spreche Deutsch.", "Yes, I speak German."),
        SentenceSpec("Ich verstehe nicht.", "I do not understand."),
        SentenceSpec("Noch einmal, bitte.", "Once more, please."),
        SentenceSpec("Wie bitte?", "Pardon?"),
    ),
    questions=(
        mean("ja", "yes", ["no", "good", "not"]),
        mean("verstehen", "to understand", ["to speak", "to order", "to pay"]),
        mean("sprechen", "to speak", ["to understand", "to drink", "to eat"]),
        mean("gut", "good", ["not", "yes", "no"]),
        which("German", "Deutsch", ["gut", "nein", "verstehen"]),
        matching([("ja", "yes"), ("nein", "no"), ("gut", "good"), ("nicht", "not")],
                 explanation="ja = yes, nein = no, gut = good, nicht = not."),
        matching([("sprechen", "to speak"), ("verstehen", "to understand"), ("Deutsch", "German"), ("noch einmal", "once more")],
                 explanation="sprechen = to speak, verstehen = to understand, Deutsch = German, noch einmal = once more."),
        choice("You did not hear what someone said. What do you ask?", "Wie bitte?",
               ["Auf Wiedersehen!", "Guten Abend!", "Ja, gut."], words=("Wie bitte",),
               explanation='"Wie bitte?" means "Pardon?" and asks someone to say it again.'),
        choice("You want the person to say it once more. What do you say?", "Noch einmal, bitte.",
               ["Ich spreche Deutsch.", "Danke, gut!", "Guten Tag!"], words=("noch einmal",),
               explanation='"Noch einmal, bitte." means "Once more, please."'),
        choice('Someone asks "Sprechen Sie Deutsch?" and you do. What do you answer?', "Ja, ich spreche Deutsch.",
               ["Ich verstehe nicht.", "Das ist lecker!", "Guten Morgen!"], words=("sprechen", "Deutsch", "ja"),
               explanation='"Ja, ich spreche Deutsch." means "Yes, I speak German."'),
        choice('Someone asks "Wie geht es dir?" What is a good answer?', "Danke, gut!",
               ["Ich heiße Anna.", "Auf Wiedersehen.", "Noch einmal, bitte."], words=("gut",),
               explanation='"Danke, gut!" means "Thanks, I am fine!"'),
        blank("Ich ___ nicht.", "I do not understand.", ["verstehe"], ["spreche", "bin"], words=("verstehen", "nicht"), difficulty=2,
              explanation='With "ich" the verb "verstehen" becomes "verstehe": "Ich verstehe nicht."'),
        blank("Ja, ich ___ Deutsch.", "Yes, I speak German.", ["spreche"], ["sprichst", "sprechen"], words=("sprechen", "Deutsch", "ja"),
              difficulty=2, explanation='With "ich" the verb "sprechen" becomes "spreche".'),
        blank("___ Sie Deutsch?", "Do you speak German?", ["Sprechen"], ["Spreche", "Sprichst"], words=("sprechen", "Deutsch"),
              difficulty=2, explanation='With the polite "Sie" the verb stays "sprechen": "Sprechen Sie Deutsch?"'),
        ordering("Once more, please.", ["Noch", "einmal", "bitte"], words=("noch einmal",),
                 explanation='"Noch einmal, bitte." means "Once more, please."'),
        drag_drop("Ich verstehe nicht.", ["I", "do", "not", "understand"], ["speak"], words=("verstehen", "nicht"),
                  explanation='"nicht" means "not" and "verstehen" means "to understand".'),
        ordering("Do you speak German?", ["Sprechen", "Sie", "Deutsch"], challenge=True, words=("sprechen", "Deutsch"),
                 explanation='"Sprechen Sie Deutsch?" asks "Do you speak German?"'),
        choice('How do you say "I do not understand"?', "Ich verstehe nicht.",
               ["Ich spreche nicht.", "Ich bin nicht.", "Noch einmal, bitte."], challenge=True, words=("verstehen", "nicht"),
               explanation='"Ich verstehe nicht." means "I do not understand."'),
        mean("nein", "no", ["yes", "good", "not"], challenge=True),
        blank("Noch ___, bitte.", "Once more, please.", ["einmal"], ["gut", "nicht"], challenge=True, words=("noch einmal",),
              explanation='"noch einmal" means "once more".'),
        choice("The coffee was great. What do you say to the waiter?", "Das ist lecker!",
               ["Wie bitte?", "Ich verstehe nicht.", "Nein, danke."], challenge=True,
               explanation='"Das ist lecker!" means "That is delicious!"'),
    ),
)

# (section settings, units). `sort_order` of a unit is its position inside ITS section.
EXTRA_SECTIONS = (
    (
        {"slug": "everyday-life", "title": "Everyday Life", "sort_order": 2, "is_published": True,
         "goal": "Count, eat, drink, describe your home and name the days of the week."},
        (NUMBERS, FOOD, HOUSE, DAYS),
    ),
    (
        {"slug": "out-and-about", "title": "Out and About", "sort_order": 3, "is_published": True,
         "goal": "Find your way around town, order in a café and keep a simple conversation going."},
        (TOWN, CAFE, TALK),
    ),
)

# Original course units + extension units, in learning order.
ALL_UNITS = (GREETINGS, INTRODUCTIONS, FAMILY, *(u for _, units in EXTRA_SECTIONS for u in units))


# --- Hindi meanings (interface language "hi"). Words and sentences are keyed by their German text. -----------

HINDI_WORDS = {
    # Greetings
    "Hallo": "नमस्ते", "Guten Morgen": "सुप्रभात", "Guten Tag": "शुभ दिन (नमस्कार)", "Guten Abend": "शुभ संध्या",
    "Auf Wiedersehen": "फिर मिलेंगे (अलविदा)", "Tschüss": "अलविदा", "Danke": "धन्यवाद", "Bitte": "कृपया / आपका स्वागत है",
    # Introductions
    "ich": "मैं", "du": "तुम (अनौपचारिक)", "Name": "नाम", "heißen": "नाम होना", "kommen": "आना", "wohnen": "रहना",
    "aus": "से / के बाहर", "bin": "हूँ (मैं ... हूँ)",
    # People and Family
    "Familie": "परिवार", "Vater": "पिता", "Mutter": "माँ", "Bruder": "भाई", "Schwester": "बहन", "Mann": "आदमी",
    "Frau": "महिला", "Kind": "बच्चा", "Freund": "दोस्त (पुरुष)",
    # Numbers
    "eins": "एक", "zwei": "दो", "drei": "तीन", "vier": "चार", "fünf": "पाँच", "sechs": "छह", "sieben": "सात",
    "acht": "आठ", "neun": "नौ", "zehn": "दस",
    # Food and Drink
    "Wasser": "पानी", "Brot": "ब्रेड", "Apfel": "सेब", "Milch": "दूध", "Kaffee": "कॉफ़ी", "Tee": "चाय", "Käse": "चीज़",
    "essen": "खाना", "trinken": "पीना",
    # Around the House
    "Haus": "घर", "Zimmer": "कमरा", "Tisch": "मेज़", "Stuhl": "कुर्सी", "Tür": "दरवाज़ा", "Fenster": "खिड़की",
    "Bett": "बिस्तर", "Buch": "किताब", "Tasche": "बैग",
    # Days and Time
    "Montag": "सोमवार", "Dienstag": "मंगलवार", "Mittwoch": "बुधवार", "Donnerstag": "गुरुवार", "Freitag": "शुक्रवार",
    "Samstag": "शनिवार", "Sonntag": "रविवार", "heute": "आज", "morgen": "कल (आने वाला दिन)",
    # Places in Town
    "Stadt": "शहर", "Straße": "सड़क", "Bahnhof": "रेलवे स्टेशन", "Schule": "स्कूल", "Park": "पार्क",
    "Supermarkt": "सुपरमार्केट", "links": "बाएँ", "rechts": "दाएँ", "geradeaus": "सीधे",
    # At the Café
    "Kellner": "वेटर", "Speisekarte": "मेन्यू", "Rechnung": "बिल", "bestellen": "ऑर्डर करना", "zahlen": "भुगतान करना",
    "Euro": "यूरो", "möchte": "चाहूँगा / चाहूँगी", "lecker": "स्वादिष्ट", "Entschuldigung": "माफ़ कीजिए",
    # Simple Conversations
    "ja": "हाँ", "nein": "नहीं", "gut": "अच्छा", "nicht": "नहीं (क्रिया के साथ)", "sprechen": "बोलना", "Deutsch": "जर्मन",
    "verstehen": "समझना", "Wie bitte": "क्या कहा?", "noch einmal": "एक बार और",
}

HINDI_SENTENCES = {
    # Greetings
    "Guten Morgen, Anna!": "सुप्रभात, अन्ना!", "Wie geht es dir?": "तुम कैसे हो?", "Danke, gut!": "धन्यवाद, मैं ठीक हूँ!",
    "Auf Wiedersehen, Herr Müller.": "फिर मिलेंगे, श्री म्यूलर।", "Bitte schön!": "आपका स्वागत है!",
    # Introductions
    "Ich heiße Anna.": "मेरा नाम अन्ना है।", "Wie heißt du?": "तुम्हारा नाम क्या है?", "Ich komme aus Indien.": "मैं भारत से हूँ।",
    "Woher kommst du?": "तुम कहाँ से हो?", "Ich wohne in Berlin.": "मैं बर्लिन में रहता/रहती हूँ।", "Ich bin Student.": "मैं छात्र हूँ।",
    # People and Family
    "Das ist mein Vater.": "यह मेरे पिता हैं।", "Das ist meine Familie.": "यह मेरा परिवार है।",
    "Meine Mutter ist Lehrerin.": "मेरी माँ शिक्षिका हैं।", "Mein Bruder heißt Max.": "मेरे भाई का नाम मैक्स है।",
    "Das ist meine Schwester.": "यह मेरी बहन है।",
    # Numbers
    "Ich habe zwei Brüder.": "मेरे दो भाई हैं।", "Wir sind fünf.": "हम पाँच लोग हैं।", "Das kostet drei Euro.": "इसकी कीमत तीन यूरो है।",
    "Ich bin zehn Jahre alt.": "मेरी उम्र दस साल है।", "Eins, zwei, drei!": "एक, दो, तीन!",
    # Food and Drink
    "Ich trinke Wasser.": "मैं पानी पीता/पीती हूँ।", "Ich esse einen Apfel.": "मैं एक सेब खाता/खाती हूँ।",
    "Ich möchte einen Kaffee, bitte.": "मुझे एक कॉफ़ी चाहिए, कृपया।", "Trinkst du Tee?": "क्या तुम चाय पीते/पीती हो?",
    "Ich mag Käse.": "मुझे चीज़ पसंद है।",
    # Around the House
    "Das ist ein Tisch.": "यह एक मेज़ है।", "Das ist eine Tür.": "यह एक दरवाज़ा है।", "Das ist mein Haus.": "यह मेरा घर है।",
    "Das ist meine Tasche.": "यह मेरा बैग है।", "Das ist ein Buch.": "यह एक किताब है।",
    # Days and Time
    "Heute ist Montag.": "आज सोमवार है।", "Morgen ist Dienstag.": "कल मंगलवार है।", "Heute ist Freitag.": "आज शुक्रवार है।",
    "Morgen ist Samstag.": "कल शनिवार है।", "Heute ist Mittwoch.": "आज बुधवार है।",
    # Places in Town
    "Wo ist der Bahnhof?": "रेलवे स्टेशन कहाँ है?", "Der Bahnhof ist links.": "स्टेशन बाईं ओर है।",
    "Die Schule ist rechts.": "स्कूल दाईं ओर है।", "Gehen Sie geradeaus.": "सीधे जाइए।",
    "Ich wohne in der Stadt.": "मैं शहर में रहता/रहती हूँ।",
    # At the Café
    "Die Speisekarte, bitte.": "मेन्यू, कृपया।", "Ich möchte Wasser, bitte.": "मुझे पानी चाहिए, कृपया।",
    "Die Rechnung, bitte.": "बिल, कृपया।", "Das ist lecker!": "यह स्वादिष्ट है!",
    "Entschuldigung, ich möchte zahlen.": "माफ़ कीजिए, मैं भुगतान करना चाहूँगा/चाहूँगी।",
    # Simple Conversations
    "Sprechen Sie Deutsch?": "क्या आप जर्मन बोलते हैं?", "Ja, ich spreche Deutsch.": "हाँ, मैं जर्मन बोलता/बोलती हूँ।",
    "Ich verstehe nicht.": "मैं नहीं समझता/समझती।", "Noch einmal, bitte.": "एक बार और, कृपया।", "Wie bitte?": "क्या कहा आपने?",
}

EXTRA_MEANINGS = {"hi": (HINDI_WORDS, HINDI_SENTENCES)}
