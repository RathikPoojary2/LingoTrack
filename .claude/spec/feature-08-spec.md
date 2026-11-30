# Feature 08 — Practice (backend)

Status: **decisions D1-D10 approved as drafted; backend implemented and tested locally. No migration was added or applied, the seed is unchanged, Neon is untouched, and Feature 08 is NOT deployed (see section 14).** Sections 1-13 are the approved proposal; section 14 records what was built and where it differs.
Traces to: `mvp.md` §15 (Practice), §9 (sidebar: Practice), §12-13 (exercises and feedback), §22 (`GET /practice`, `POST /practice/sessions`), §23 (answer-leak protection); roadmap Day 3 "Revision and Practice endpoints" and Day 6 "Practice, Revision (reuses exercise components)".

## 1. Scope, taken from the documents
The agreed order after Feature 07 is Practice, Translation, Achievements, Admin. What the documents say Practice is:
- "Practice is separate from the structured Learn path." (§15)
- Categories: **Vocabulary, Grammar, Translation, Mixed, Speaking**. "Users can select a practice category and complete additional exercises without following the course sequence." (§15)
- "Gemini 3 Live powers the optional speaking/conversation experience; ordinary practice continues to work without Gemini." (§15, §19)
- Endpoints named as examples: `GET /practice`, `POST /practice/sessions` (§22: "exact schemas and methods should be finalized during implementation").
- It reuses the interactive exercise types and immediate feedback of Learn (§12-13).

So Feature 08 = **the Practice backend for the four non-speaking categories**: let a learner pick a category and get a set of answer-free exercises, answered through the existing answer API. **Speaking practice is not in scope** (it is the optional Gemini feature, §19, roadmap Day 7 stretch); the spec only proposes how the category list reports it (D4). Nothing here is invented beyond the documents except the mapping of categories onto the data we have (§4), which is flagged for your approval.

## 2. How it builds on Features 01-07 (reuse; no duplicated logic)
| Existing piece | Reused for |
| --- | --- |
| `POST /questions/{id}/answer` (Feature 05): evaluation, idempotency (`submission_id`), +10 XP first correct, retries, 403 locked, 409 challenge/not started, 404 hidden | **the only way Practice answers are submitted**. No new scoring, XP or idempotency code |
| `content._question_out` (allow-listed, shuffled, answer-free question object) | every question Practice returns |
| `progress.unit_states` (ordering, locking, visibility, learning-language isolation) | which units are eligible |
| `question_answers` (+ `created_at`) | "never answered / least recently answered" rotation |
| Feature 07 mastery | **automatic**: a practice answer is a counted answer for the linked words, so Practice updates Vocabulary status and Revision priority with no extra code |
| Feature 06 dashboard | automatic: practice XP counts toward XP total, daily goal and streak (correct practice answers already count) |
| `get_onboarded_user`, `find_leaks` scanner, fixtures | auth and tests |

## 3. User flows
1. **Pick a category:** `GET /practice` returns the categories with how many exercises each has right now.
2. **Get exercises:** `GET /practice/{category}?limit=10` returns up to `limit` answer-free questions.
3. **Answer:** for each question the client calls the existing `POST /questions/{id}/answer` with a fresh `submission_id`, gets `correct`/`incorrect`, the author explanation, XP and attempt number, and may retry (unlimited, Feature 05 decision 1).
4. **Continue:** calling `GET /practice/{category}` again returns the next set; questions just answered move to the back, so the learner sees new material before repeats.

There is no session object: the client holds its own "current set" (same decision as Feature 07 D5).

## 4. Schema findings that shape the design
1. **Questions have no category/topic field.** `questions` has `type`, `difficulty`, `unit_id`, `is_challenge`, `is_published`. §15's categories therefore have to be derived or stored (D3).
2. **Practice can only offer questions the answer endpoint accepts.** `POST /questions/{id}/answer` returns 409 "Unit not started" unless the unit has a progress row, 403 if the unit is locked, and 409 for challenge questions. The eligible pool is therefore **published, non-challenge questions of units that are unlocked and started**. Offering questions of unstarted units would hand the client questions it cannot answer; relaxing the rule would change approved Feature 05 behavior (not proposed).
3. **The pool is thin today.** Published non-challenge questions: 12 (multiple choice 6, matching 3, drag-and-drop 2, ordering 1). There are **no published `fill_blank` practice questions** (all 5 seeded fill-in-the-blank questions are challenge questions), so a Grammar category would be empty. The 10 unpublished Feature 07 drafts (all `multiple_choice`) would raise Vocabulary from 9 to 19 once reviewed and published.
4. Practice and Revision overlap on purpose: Revision ranks weak words; Practice is category-driven extra exercise. Both answer through the same endpoint.
5. Revision (Feature 07) currently accepts questions of units that are **unlocked**, not necessarily **started**; the evidence is a convention (a linked word is encountered only by starting its unit). Practice will use the stricter "unlocked and started" rule (D9 proposes aligning Revision).

## 5. Proposed category mapping (D3)
Derived from the question `type`, so no migration and no new content fields:

| Category | Question types | Today's published pool (practice, non-challenge) |
| --- | --- | --- |
| `vocabulary` | `multiple_choice`, `image_selection`, `listening`, `matching` (recognising words and meanings) | 9 (19 with the 10 reviewed drafts) |
| `translation` | `drag_drop`, `sentence_ordering` (building a sentence in either direction) | 3 |
| `grammar` | `fill_blank` (verb forms, possessives, articles) | **0** (needs new content) |
| `mixed` | all of the above | 12 |
| `speaking` | n/a | not part of this feature |

Limits: type is an approximation (a multiple-choice sentence question is "vocabulary"). The alternative is a stored `questions.practice_category` column (migration 0007, seed-owned, admin-editable later). I recommend deriving now and adding the column when the Admin question management feature needs it.

## 6. API contracts
All: signed-in, onboarded learner (401 / 403 disabled / 403 `Onboarding required`). No user ID accepted. **Read-only: GET never writes.**

### `GET /practice`
```json
{
  "categories": [
    {"key": "mixed",       "available_count": 12},
    {"key": "vocabulary",  "available_count": 9},
    {"key": "translation", "available_count": 3},
    {"key": "grammar",     "available_count": 0},
    {"key": "speaking",    "available_count": 0, "available": false, "reason": "coming_soon"}
  ]
}
```
`available_count` = eligible questions (section 4.2) for that category right now, counted from stored data. `speaking` is a fixed "coming soon" entry, not a fabricated count (D4).

### `GET /practice/{category}?limit=10`
`category` in `vocabulary | translation | grammar | mixed` (anything else, including `speaking`, is 404 for unknown/unavailable). `limit` 1 to 20, default 10 (422 otherwise).
```json
{ "category": "vocabulary", "available_count": 9, "questions": [ <the same answer-free question object as GET /units/{id}/questions> ] }
```
Empty pool gives `questions: []` with 200 (the client shows an empty state); it is not an error.

### Selection rules (deterministic, D6)
Eligible questions of the category, ordered by: never answered first, then least recently answered (practice answers only), then unit order, `sort_order`, id. `mixed` interleaves the three categories round-robin (each in its own order above) so a set shows variety. At most `limit`, each question once. Repeated calls rotate because answering moves a question to the back.

### Answering
Unchanged: `POST /questions/{id}/answer` (Feature 05). No `POST /practice/sessions` (D2). Challenge questions are never returned.

## 7. Validation and security
- Auth, onboarding gate, learning-language isolation, unit locking and "started" rule all come from `unit_states`; hidden (unpublished) content is never returned.
- Responses use the allow-listed question serializer: no `is_correct`, positions, match keys, option-level correctness or explanations; the recursive leak scanner runs on every Practice response.
- `category` is a closed enum; `limit` is range-checked by Pydantic; no free text reaches SQL.
- Per-request cost: unit states (existing, ~3 queries) plus one question query and one last-answered query; no N+1.
- Read-only is asserted by row counts. Anything a learner submits goes through the already-tested answer path.

## 8. Database impact
**None under the recommended options**: no new table, column or migration, no seed change. (If D3 chooses a stored category: additive migration 0007 adding `questions.practice_category` plus seed values; preview and local PostgreSQL verification first, applied only on your approval.) Reading `question_answers` for rotation uses the existing `(user_id, question_id, attempt_number)` unique index.

## 9. Test plan
Mocked (SQLite, fake Google): access (401/403); empty states (nothing started: all counts 0, no questions); category counts and mapping by type (parametrized); only unlocked **and started** units; locked, unpublished, challenge and other-language questions never offered; rotation (never answered first, then least recently answered, answered question moves back, deterministic); `mixed` interleave; `limit` bounds and validation (422); unknown category 404 and `speaking` 404; answering a returned question works through the existing endpoint (XP +10 once, replay idempotent) and updates dashboard XP and Feature 07 word status (integration, no new scoring code); isolation between learners; read-only; leak scan and exact key set; no change to Feature 05/07 responses. Mutation check of the eligibility and rotation rules. Real PostgreSQL scratch cluster only if any SQL beyond existing patterns is added (none expected).

## 10. Frontend inventory (checked in the repository)
**Nothing exists.** The repository contains only `backend/` and `.claude/`: no `package.json`, no React/JS/TS/HTML/CSS files (searched outside the Python virtualenv), no `frontend/` folder, no API client, router, design tokens, mascot or assets. `.claude/agents/frontend-builder.md` is an agent definition, not code. Therefore **missing**: the React app scaffold and routing; the Learn page and unit flow; **every exercise component** (multiple choice, matching, drag-and-drop with tap alternative, ordering, fill in the blank, image selection, listening); the feedback/XP animation layer; the Practice page (category picker, exercise runner, empty and "coming soon" states); and the Dashboard, Vocabulary and Revision pages. Per `CLAUDE.md`, the frontend starts after the backend is finished and tested; Practice and Revision UIs should reuse the Learn exercise components (roadmap Day 5-6), so those components come first.

## 11. Decisions I need from you
| # | Decision | My recommendation |
| --- | --- | --- |
| D1 | Feature 08 = Practice backend for vocabulary / translation / grammar / mixed; Speaking stays a separate later feature | Yes |
| D2 | Endpoints `GET /practice` and `GET /practice/{category}`; answers through the existing `POST /questions/{id}/answer`; **no** `POST /practice/sessions` and no sessions table | Yes: no new write path, no duplicated scoring/XP/idempotency |
| D3 | Categories derived from question type (section 5), no migration, instead of a stored `practice_category` column (0007) | Derive now; add the column with the Admin question editor |
| D4 | `GET /practice` lists `speaking` as a fixed "coming soon" entry (vs omitting it) | Include, so the UI can show the "coming soon" card |
| D5 | Pool = published, non-challenge questions of units that are unlocked **and started**; do not change Feature 05's "must start" rule | Yes |
| D6 | Selection: never-answered first, then least recently answered; `mixed` interleaves; deterministic; limit default 10, max 20 | Yes |
| D7 | Practice answers feed XP, daily goal, streak and Feature 07 mastery automatically (no special casing) | Yes |
| D8 | Content: do not author grammar or extra practice questions inside Feature 08; do it in a separate reviewed content step (after the Feature 07 draft review). Until then Grammar reports 0 and the pool is small | Yes: German content needs your review |
| D9 | Align Revision (Feature 07) with the same "unlocked and started" rule (small consistency change, no behavior change for current data) | Yes |
| D10 | **Deployment gate:** implement and test Feature 08 locally only; do not deploy it ahead of the pending Feature 07 gate | Yes |

## 12. Pending Feature 07 deployment gate (unchanged, still open)
1. Your review of the 10 unpublished German draft questions (and removal of the `Draft: unpublished until reviewed.` marker from their learner-facing explanations).
2. Your explicit approval to apply migration `0006` to Neon.
3. Your explicit approval to run the modified seed against Neon (adds 32 links and the 10 unpublished drafts, questions 31 to 41).
4. A live smoke test of `/revision`.
**Important:** the repository code already reads `question_vocabulary` in `GET /vocabulary`, `GET /dashboard` and `GET /revision`. Until 0006 is applied, running the current API against Neon would fail on those endpoints. Feature 08 adds no database dependency, but nothing should be deployed from this repository until that gate is completed. Applying 0006 and seeding on Neon remain subject to your explicit approval; this document does not authorise either.

## 13. Implementation plan (after approval)
1. Update this spec with your decisions.
2. `services/practice.py` (eligibility, category mapping, rotation, round-robin), `schemas/practice.py`, `api/practice.py`; optional D9 alignment in `services/revision.py`.
3. Tests (section 9) with a mutation check, then the full suite.
4. Report changed files and results and stop. No migration, no seed change, no Neon access; deployment follows the Feature 07 gate and your approval.

---

# 14. Implementation record (Feature 08, built locally)

## 14.1 What was built, as approved
- `GET /practice` returns `categories` in the order `mixed, vocabulary, translation, grammar, speaking`. Each entry is `{key, available_count}`; `speaking` is the fixed placeholder `{key: "speaking", available_count: 0, available: false, reason: "coming_soon"}`. The endpoint drops null fields (`response_model_exclude_none`) so the first four entries keep exactly two keys; no Gemini or other speaking code exists.
- `GET /practice/{category}?limit=` for `vocabulary | translation | grammar | mixed` returns `{category, available_count, questions}`, `limit` 1 to 20 (default 10, else 422). `speaking`, other-case spellings and anything unknown are 404 `Practice category not found`. An empty pool is 200 with `questions: []`.
- **Categories come from the question type** (`vocabulary`: multiple_choice, image_selection, listening, matching; `translation`: drag_drop, sentence_ordering; `grammar`: fill_blank; `mixed`: all of them). No migration, no column, no seed change.
- **Eligible questions** = published, non-challenge, in a unit that is unlocked **and started**, in the learner's learning language (all through the existing `progress.unit_states`; helper `progress.open_unit_ids`, additive).
- **Order** per category: never answered first, then least recently answered (practice answers only; challenge answers never count), then path position, question order, id. `mixed` is a round-robin across vocabulary, translation, grammar in that order, skipping empty categories, and each category keeps its own rotation. `available_count` is the whole eligible pool, not limited by `limit`.
- Questions use the existing `content._question_out` serializer; answering uses the existing `POST /questions/{id}/answer` (XP, idempotency, replay, mastery, dashboard unchanged).

## 14.2 Revision alignment (D9)
`services/revision.py` now offers only questions of units that are unlocked **and started** (`_open_unit_ids`, using the same helper). No other Feature 07 behavior changed; the existing Feature 06 and 07 tests pass unmodified. For current data this changes nothing (a word is encountered only by starting its unit); it matters only if a word was encountered another way or a question is linked across units.

## 14.3 Not done on purpose
No grammar or extra practice content (D8): **Grammar reports 0** until fill-in-the-blank practice questions exist; Vocabulary is 9 until the 10 Feature 07 drafts are reviewed and published. No `POST /practice/sessions`, no sessions table, no category column, no Gemini.

## 14.4 Tests
`tests/test_practice.py` (38 tests, mocked SQLite): access (401 and 403 on all three paths), empty pools, index shape and the speaking placeholder, category derivation for every question type, no migration or column, 404 categories, challenge/unpublished/locked/not-started/other-language/unpublished-unit exclusion, path-order pool, determinism, rotation, mixed interleave (with and without empty categories, own rotations), limits and caps, XP/idempotency/dashboard/mastery integration through the existing endpoint, read-only, learner independence, answer-leak scan and exact key sets, Revision alignment. Mutation checks (include challenge, drop the started rule, drop the rotation, concatenate instead of interleave) fail the intended tests.

## 14.5 Deployment gate (unchanged, still open)
Feature 07 is not deployed: migration `0006`, the modified seed, the review of the 10 German drafts (including removing their `Draft: unpublished until reviewed.` marker) and the live `/revision` smoke test are pending, each needing your explicit approval. The repository code reads `question_vocabulary` (in `/vocabulary`, `/dashboard`, `/revision`), so **this version must not be deployed against Neon until that gate is complete.** Feature 08 itself adds no database dependency.
