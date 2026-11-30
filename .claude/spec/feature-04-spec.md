# Feature 04: Learning content delivery (read APIs)

Sources: `.claude/mvp.md` (§7, §10–12, §14, §21–23) is the product source of truth. `.claude/spec/features.md` holds the approved decisions and security requirements. This file is the resulting spec and plan. Feature 05 (attempts, scoring, progress, vocabulary history, unit locking) is **out of scope**.

## Conflicts and ambiguities found, and how they are resolved

| # | Issue | Resolution |
| --- | --- | --- |
| 1 | The request names `feature-04-spec.md`, which did not exist. | `features.md` is treated as the approved constraints; this file is created as the spec. |
| 2 | `.claude/CLAUDE.md` Day 2 lists `/vocabulary` and `/sentences`; `features.md` defers `GET /vocabulary` and drops a separate `GET /sentences`. | `features.md` wins. Sentences arrive inside `GET /units/{id}`. CLAUDE.md is left unchanged (not asked); it should be updated when Feature 05 starts. |
| 3 | `mvp.md` §21 lists only a `sentences` table, but sentence translations must be extensible per interface language (decision 3). | Add `sentence_translations`, mirroring `vocabulary_translations`. A small, additive deviation from the §21 table list. |
| 4 | Some question text is written in the *interface* language (answer tiles such as `I drink water`, English hints, explanations), which `mvp.md` does not model. | Each question has `text_language_code` (seeded `en`). The response carries `is_fallback = (text_language_code != user's interface language)`. Per-language question text is a later extension. |
| 5 | Listening and image-selection questions need audio/images that do not exist. | They are seeded **unpublished** and become visible when media references are set. Publishing a question without its required media is rejected by the question rules. |
| 6 | The §12 "Speaking" exercise depends on Gemini Live. | No speaking question type in this feature. |
| 7 | "Translation exercises" in the admin list vs. §12 drag-and-drop sentence building. | Translation with tiles is the `drag_drop` type. No separate type. |
| 8 | §14 requires an admin-configurable pass threshold but gives no value; `features.md` says 70% and asks to define rounding. | Stored per unit (`pass_threshold_percent`, 1..100, default 70). Rules below. Admin editing API arrives with the admin APIs. |
| 9 | A unit's lock state depends on progress. | Not implemented here (Feature 05). Feature 04 still enforces publication visibility, authentication, and onboarding. |
| 10 | "Level" vs "course": which courses does a learner see? | Courses of the user's learning language that are published. Level is not used as a filter (only A1 content exists; a B1 user would otherwise see nothing). |

## Scoring rules (stored data now; applied in Feature 05)
- A unit's pass mark is `pass_threshold_percent` (integer, 1–100, default 70).
- **Pass test, no rounding:** `passed ⇔ total > 0 AND correct * 100 >= pass_threshold_percent * total`, where `total` = published challenge questions and `correct` = correctly answered ones. Example: 7/10 at 70 passes; 6/9 (66.7%) fails at 70.
- Displayed percentage rounds half up and is for display only; it never decides pass/fail.
- **Units with no published challenge questions** (`challenge_question_count = 0`) cannot be scored. Feature 05 will mark them complete when the learner finishes the lesson flow, with no score and no pass test. The unit payload exposes `challenge_question_count` so clients can tell.

## Data model (migration `0003`, additive, no data seeded by the migration)
- `courses(id, slug UNIQUE, language_code FK languages, level CHECK CEFR, title, description, is_published, created_at, updated_at)`; index `(language_code, is_published)`.
- `sections(id, course_id FK CASCADE, slug, title, goal, sort_order, is_published)`; UNIQUE `(course_id, slug)`, UNIQUE `(course_id, sort_order)`.
- `units(id, section_id FK CASCADE, slug, title, goal, intro, illustration_ref, sort_order, pass_threshold_percent CHECK 1..100 DEFAULT 70, is_published)`; UNIQUE `(section_id, slug)`, `(section_id, sort_order)`.
- `vocabulary(id, unit_id FK CASCADE, word, pronunciation, image_ref, audio_ref, sort_order)`; UNIQUE `(unit_id, word)`, `(unit_id, sort_order)`.
- `vocabulary_translations(vocabulary_id FK CASCADE, language_code FK languages, meaning)`; PK `(vocabulary_id, language_code)`.
- `sentences(id, unit_id FK CASCADE, text, audio_ref, sort_order)`; UNIQUE `(unit_id, sort_order)`.
- `sentence_translations(sentence_id FK CASCADE, language_code FK languages, translation)`; PK `(sentence_id, language_code)`.
- `questions(id, unit_id FK CASCADE, type CHECK, prompt, hint, prompt_image_ref, prompt_audio_ref, explanation, difficulty CHECK 1..3, is_challenge, sort_order, is_published, text_language_code FK languages)`; UNIQUE `(unit_id, sort_order)`.
  Types: `multiple_choice`, `image_selection`, `listening`, `drag_drop`, `sentence_ordering`, `fill_blank`, `matching`.
- `question_options(id, question_id FK CASCADE, text, image_ref, audio_ref, side CHECK left/right/NULL, is_correct, correct_position CHECK >= 1 or NULL, match_key)`; index on `question_id`.
  Answer data (`is_correct`, `correct_position`, `match_key`) lives only here and is **never** serialized to learners.
- IDs are UUIDs. Seeded rows use deterministic UUIDv5 so re-seeding is idempotent. Option IDs are derived from the option *text*, not its position, so an ID never reveals the answer order.

## Question rules (`app/services/question_rules.py`, shared by the seed and future admin APIs)
- `multiple_choice`, `image_selection`, `listening`: ≥ 2 options, exactly one `is_correct`, no positions, no sides.
- `drag_drop`: correct tiles have positions 1..k contiguous and unique; distractor tiles have no position.
- `sentence_ordering`: every option has a position, 1..n contiguous and unique, no distractors.
- `fill_blank`: the prompt contains `___` once per blank; correct tiles have positions 1..blanks; the rest are distractors.
- `matching`: options carry `side` and `match_key`; every key appears exactly once on each side; ≥ 2 pairs.
- Option text is unique within a question (and side). Difficulty 1–3.
- A published `listening` question needs `prompt_audio_ref`; a published `image_selection` question needs `image_ref` on every option.

## Endpoints (all require a signed-in, onboarded user)
Authentication failures return 401, disabled accounts 403, and a signed-in user who has not completed onboarding gets **403 `Onboarding required`**.

| Endpoint | Behavior |
| --- | --- |
| `GET /courses` | Published courses in the user's learning language |
| `GET /courses/{id}` | Course with its published sections and units (no vocabulary or questions) |
| `GET /sections?course_id=` | Published sections (with units) of the user's learning-language courses; optional course filter |
| `GET /sections/{id}` | One section with its published units |
| `GET /units/{id}` | Unit details, vocabulary and sentences with meanings/translations in the user's interface language |
| `GET /units/{id}/questions?challenge=` | Published questions; optional `challenge=true/false`; options shuffled by the server |

Visibility: a resource is visible only if it and all its parents are published and the course language matches the user's learning language; otherwise **404** (same response as an unknown ID).

**Meanings and translations:** the user's interface-language row is used; otherwise English with `is_fallback = true` and `meaning_language = "en"`; if neither exists, the text is `null` and `is_fallback = true`.

**Question payload:** `id, type, prompt, hint, prompt_image_ref, prompt_audio_ref, difficulty, is_challenge, text_language_code, is_fallback, options[{id, text, image_ref, audio_ref, side}]`. `side` is non-null only for matching (left items first, then right items, each group shuffled independently). No answer data, answer counts, explanations or ordering hints. Explanations are shown only after submission (Feature 05).

## Seed (idempotent, run separately; not part of the migration)
- `python -m app.seed.content` (from `backend/`). Upserts by deterministic ID; running it twice changes nothing; stale options of a seeded question are removed.
- Content: German A1 course, **Foundation** section, units **Greetings**, **Introductions**, **People and Family** (8–9 words each, 5–6 sentences each, 9–11 questions each, challenge subset flagged), English meanings only, media references empty.
- Every question is validated by the question rules before it is written.

## Tests
Mocked (in-memory SQLite, mocked Google): auth/onboarding gating, language scoping, publication visibility, 404s, fallback marking, meanings in interface language, query filter, shuffling, **recursive scan of every learner-facing response for answer fields**; question rule unit tests; seed idempotency and validity; migration offline SQL review. Real Neon / real Google checks are listed in the final report and need approval to run.

## Out of scope
Attempts, scoring, XP, progress, unit locking, `GET /vocabulary`, `GET /sentences`, admin editing, speaking exercises, UI translation, frontend.
