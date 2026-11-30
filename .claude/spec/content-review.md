# German A1 content review record

Scope: the 10 practice questions that were seeded as unpublished drafts in Feature 07, and the 5 grammar practice
(fill-in-the-blank) questions added in the backend-completion pass. Everything else in the seed was reviewed and approved
in Feature 04.

**Reviewer and limits (read this first).** These 15 questions were reviewed by the assistant (Claude), not by a native
German speaker. The review checked: the German against the unit's own approved vocabulary and sentences, the English
meaning against the stored vocabulary meaning, that exactly one option is correct, that no distractor is a valid
alternative, that the question type's structural rules hold (the same rules the admin API enforces), and that no
learner-facing text contains a draft marker. All German used is basic A1 and appears in, or is a regular inflection of,
words already in the approved seed. **A native-speaker confirmation is still recommended before a public launch.** If a
reviewer disagrees with any item, correct it in `backend/app/seed/content_data.py` and re-run the seed (the seed owns the
text), or edit it through `PUT /admin/questions/{id}`.

Publication: the seed now marks these questions published, so **new and development databases get them published**. The
live Neon rows were created unpublished and the seed never changes a publication flag it does not own, so on Neon they
stay unpublished until an admin publishes them (`python -m app.cli publish-seeded --apply`, or
`PATCH /admin/questions/{id}/publish`). Nothing has been published on Neon.

## A. Reviewed practice questions (10)

| Unit | Prompt | Correct answer | Linked word | Check |
| --- | --- | --- | --- | --- |
| Greetings | Which German phrase means "good day"? | Guten Tag | Guten Tag | Meaning matches the vocabulary ("Good day"); distractors Guten Abend, Guten Morgen, Auf Wiedersehen are different greetings |
| Greetings | Which German phrase means "good evening"? | Guten Abend | Guten Abend | Meaning matches ("Good evening"); distractors Guten Tag, Guten Morgen, Tschüss |
| Introductions | What does "kommen" mean? | to come | kommen | Matches the vocabulary meaning; distractors "to live", "to be called", "to thank" are the other taught verbs and a different word |
| Introductions | What does "aus" mean? | from / out of | aus | Matches the vocabulary meaning ("from / out of"); distractors in, with, for are not meanings of "aus" |
| Introductions | Which word means "am" in "I am"? | bin | bin | Matches ("am (as in 'I am')"); distractors bist, sind, ist are the other forms of "sein" already used in the approved challenge |
| People and Family | What does "Familie" mean? | family | Familie | Matches; distractors friend, child, woman |
| People and Family | What does "Mann" mean? | man | Mann | Matches; distractors woman, child, father. ("Mann" can also mean "husband"; that sense is not offered) |
| People and Family | What does "Frau" mean? | woman | Frau | Matches; distractors man, mother, child. ("Frau" can also mean "wife / Mrs."; not offered) |
| People and Family | What does "Kind" mean? | child | Kind | Matches; distractors friend, family, brother |
| People and Family | What does "Freund" mean? | friend | Freund | The vocabulary meaning is "friend (male)"; the option is the plain "friend" and the explanation states "a male friend" |

The explanations of these 10 were stripped of the internal text "Draft: unpublished until reviewed." They now read, for
example, `"Guten Tag" means "good day".`

## B. Added grammar practice (fill in the blank, 5)

| Unit | Prompt (blank) | Correct tile | Distractors | Completed sentence | Rule taught |
| --- | --- | --- | --- | --- | --- |
| Introductions | Ich ___ Anna. | heiße | heißt, heißen | Ich heiße Anna. | "ich" takes -e (the sentence is in the approved unit) |
| Introductions | Ich ___ in Berlin. | wohne | wohnst, wohnen | Ich wohne in Berlin. | "ich" takes -e (the sentence is in the approved unit) |
| Introductions | Du ___ aus Indien. | kommst | komme, kommen | Du kommst aus Indien. | "du" takes -st (the same rule the approved challenge "Woher kommst du?" uses) |
| People and Family | Das ist ___ Mutter. | meine | mein, meinen | Das ist meine Mutter. | feminine nouns take "meine" (as in the approved "Das ist meine Familie.") |
| People and Family | Das ist ___ Bruder. | mein | meine, meinen | Das ist mein Bruder. | masculine nouns take "mein" (as in the approved "Das ist mein Vater.") |

Each has an English translation as its hint, one correct tile, two distractors that are wrong forms for that sentence,
difficulty 2, and links to the vocabulary words it practises.

## C. Still unpublished (media required, not a content-review issue)

Three `listening` questions need audio files and one `image_selection` question needs pictures. Publishing them is
refused by both the seed rules and the admin API until the media references exist.

## D. Open content decisions

1. Native-speaker confirmation of sections A and B (recommended, not blocking development).
2. Whether to add grammar practice for the Greetings unit (it has none; its content is fixed phrases).
3. Audio and picture assets for the four media questions.


## Curriculum extension (German A1, sections 2 and 3) and Hindi meanings

Authored and checked by Claude (not by a native speaker); native-speaker review of the German and of all Hindi text is still
required before this is presented as final. Everything below is media-free, validated by `question_rules`, and linked only to
its own unit's vocabulary. Every fill-in-the-blank completes a sentence taught in the same unit, and the English hint makes
the answer unique. Running `python -m app.seed.content` creates these rows published; nothing runs against Neon without approval.

| Section | Unit | Words | Sentences | Questions (practice + challenge) | Grammar focus |
| --- | --- | --- | --- | --- | --- |
| Everyday Life | Numbers | 10 | 5 | 14 + 6 | counting, sums, number + noun |
| Everyday Life | Food and Drink | 9 | 5 | 15 + 5 | ich esse / ich trinke / ich möchte |
| Everyday Life | Around the House | 9 | 5 | 14 + 6 | ein / eine / mein / meine |
| Everyday Life | Days and Time | 9 | 5 | 15 + 5 | days, heute / morgen |
| Out and About | Places in Town | 9 | 5 | 15 + 5 | places, links / rechts / geradeaus |
| Out and About | At the Café | 9 | 5 | 15 + 5 | ordering, möchte, polite phrases |
| Out and About | Simple Conversations | 9 | 5 | 16 + 5 | ja / nein, sprechen / verstehen, asking to repeat |

Hindi (`hi`) meanings exist for all 89 words and all 51 sentences (including the three original units). Hindi verbs that
depend on the speaker's gender are written with both forms (for example "पीता/पीती हूँ"). Kannada, Tamil and Telugu meanings are
not provided yet and fall back to English.

Known limit: question prompts and explanations are stored in English only (one language per question), so a Hindi learner sees
Hindi interface text and Hindi word meanings but English instructions inside questions.

## Learning content for every learning language (audit and additions)

### Audit (read-only queries on Neon at revision 0008, plus the seed code)
Supported **learning** languages (languages table, `is_learning_language = true`): English, German, Spanish, French, Italian, Japanese.
Hindi, Kannada, Tamil and Telugu are **interface-only** languages (a learner can pick them to read the app, but they cannot be learned).

| Language | Course on Neon before this work | Why |
| --- | --- | --- |
| German | `de-a1`, published, 3 sections, 10 units, 183 published questions | complete |
| Spanish, French, Italian, Japanese, English | **no course at all** (not unpublished drafts) | the seed only ever defined German; nothing existed to publish |

Neon had no draft or unpublished course content for any language besides the 4 media-dependent German questions, so there was nothing valid to
"just publish": the content had to be written. Other findings: the backend already filters courses by the learner's learning language, so
no API change was needed; `vocabulary_translations` / `sentence_translations` already support per-interface-language meanings.

### What was added (prepared and tested locally; NOT applied to Neon)
`app/seed/content_{es,fr,it,ja,en}.py` (authored per language, not word-swapped) built into exercises by `app/seed/content_builder.py`
(same validated question builders as German), loaded through `app/seed/content_data_langs.py`. Seed ids are deterministic and namespaced by
course slug (`es-a1`, ...), so German ids and all existing rows are unchanged; publication flags are insert-only as before.

| Course | Units | Words | Sentences | Questions (all published) | Meanings stored |
| --- | --- | --- | --- | --- | --- |
| Spanish `es-a1` | 6 in 2 regions | 50 | 31 | 180 | en, hi |
| French `fr-a1` | 6 | 50 | 31 | 178 | en, hi |
| Italian `it-a1` | 6 | 50 | 31 | 178 | en, hi |
| Japanese `ja-a1` (hiragana/katakana, romaji pronunciation) | 6 | 50 | 30 | 175 | en, hi |
| English `en-a1` (for Hindi, Kannada, Tamil, Telugu speakers) | 6 | 50 | 29 | 52 | en gloss, hi, kn, ta, te |

Units per course: Greetings, Introductions, Numbers, Food and Drink, Places and Directions, At the Café. Language-specific grammar is taught and
drilled: Spanish tú/ser/tener/estar and gender; French tu/vous, elision, être/avoir, partitives; Italian essere/avere, vorrei, il/la; Japanese
particles は/を/に, です/ます, counters; English am/are/is, polite requests, prepositions. Each unit has meaning questions (not English course),
two matching sets, ordering and drag-and-drop from real sentences, grammar blanks and situational choices; 5-11 are challenge questions.

### Limits (be honest about these)
* **Not reviewed by native speakers.** Everything is Claude-authored. Hindi meanings are drafted by Claude; **Kannada, Tamil and Telugu
  meanings (English course only) especially need a native check.** Japanese uses kana only (no kanji) on purpose.
* The English course has far fewer questions (6-9 per unit, 52 total) than the others: with English as the target there is no neutral
  language to ask "What does X mean?" in (a question has one text language), so it uses grammar blanks, polite-situation choices,
  answering with word tiles and word-to-emoji/number matching. Meanings live on the word and sentence cards.
* Question prompts, hints and explanations are English only (existing limit); on Hindi screens they stay English.
* No audio or pictures exist, so no listening or image questions were created (nothing is left unpublished: nothing depends on media).
* Courses are 6 units each (German has 10). More units can be added through the same tables or the admin dashboard.
