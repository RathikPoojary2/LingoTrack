# Feature 07 — Vocabulary Mastery and Revision (backend)

Status: **decisions D1-D10 approved; backend implemented and tested; migration 0006 previewed and verified on a local PostgreSQL but NOT applied to Neon; the modified seed has NOT been run against Neon.** Sections 1-12 are the original proposal; **section 13 records the approved decisions and the final precise rules, and wins where it differs.**
Traces to: `mvp.md` §16 (Revision), §17 (Vocabulary), §8E (dashboard revision reminder), §21 (`user_vocabulary`: "mastery and review state"), §22 (`GET /revision`). It fulfils the deferral in `feature-05-decisions.md` decision 3 ("defer Mastered/Learning/Needs Review labels ... until the revision feature provides the required question-to-word relationship") and the "revision reminder" gap recorded in `feature-06-spec.md` §3.

## 1. Why this is Feature 07
Roadmap Day 3 still lists: vocabulary mastery, revision and practice, translation, achievements, admin. Of these, **mastery + revision** is the next dependency:
- it is the only remaining item built purely on data Features 04-06 already store (answers, timestamps, encountered words);
- it unblocks two things already promised: the Vocabulary page categories (§17) and the dashboard revision reminder (§8E);
- the others are independent and larger: Practice (§15, categories and sessions), UI translation (§7, external Google API, caching, rate limits), Achievements (§8G, new tables and awarding rules), Admin (§20, many routes). They become Features 08+ in a proposed order of Practice, Translation, Achievements, Admin.

Frontend: **no frontend files exist** (no `package.json`, no React code). Nothing to reuse or change there; the CLAUDE.md workflow starts React only after the backend is finished and tested.

## 2. What it builds on (reuse)
| Existing piece | Reused for |
| --- | --- |
| `question_answers` (user, question, `is_correct`, `created_at`, `submission_id` vs `challenge_attempt_id`) | the only source of mastery and "last reviewed"; **no new learner-data table** |
| `user_vocabulary` (encountered words, Feature 05) | the set of words a learner can have a status for |
| `POST /questions/{id}/answer` (idempotent, immediate feedback, +10 XP first correct, 409 for challenge questions, locks/visibility checks) | **the answering path for revision**: no new write endpoint |
| `content._question_out` allow-listed question payload | revision questions (answer-free, same shape as `GET /units/{id}/questions`) |
| `progress.unit_states`, `content.visible_unit` | lock and visibility rules for every revision question and word |
| `meanings.pick_translation` | word meanings with English fallback |
| `GET /vocabulary` (Feature 05) | extended, not replaced |
| `GET /dashboard` (Feature 06) | gains a small `revision` block |
| `get_onboarded_user`, leak scanner, test fixtures | auth, security tests |

## 3. Schema findings that shape the design
1. **Questions are not linked to vocabulary words.** `questions` has `unit_id` only; `vocabulary` has `unit_id` only. A word's performance therefore **cannot be calculated from existing data**. This needs a new content-link (§6).
2. **Challenge answers must not feed mastery.** Feature 05 decision 5 (and the change just made) hides per-question results of a failed challenge so it cannot be solved by elimination. A word status that changes when a challenge question is answered wrongly would leak exactly that. Mastery is therefore computed from **practice/revision answers only** (`submission_id IS NOT NULL`), which already get immediate feedback.
3. **The practice pool is thin:** each seeded unit has only 4 published non-challenge questions (12 in total), and 5 challenge questions each. Checked for *Greetings*: practice questions cover 6 of its 8 words; *Guten Tag* and *Guten Abend* appear only in challenge questions. The other two units need the same audit. Without more practice questions a revision session would have little to offer.
4. **Multi-word questions** (matching has 4 words, ordering/drag-drop a whole sentence) cannot say which word was wrong; a wrong answer would mark all linked words.
5. `user_vocabulary` has no state columns. Storing mastery there would require writing it inside Feature 05's submission transaction (changing approved logic and adding a stale-state risk), so this proposal **derives** status on read instead.

## 4. Proposed scope
**In:**
- `question_vocabulary` content link and its seed (§6).
- A mastery calculation per encountered word (§5).
- `GET /revision`: summary, ranked words, and an answer-free question set (read-only).
- `GET /vocabulary` gains `status`, `last_reviewed_at`, and an optional `?status=` filter (the Mastered / Learning / Needs Review categories).
- `GET /dashboard` gains `revision: {due_count, needs_review_count}`.
- A small amount of new practice content so every word is reachable (§8).

**Out (later features):** Practice categories and sessions (§15), translation, achievements, admin APIs, speaking, example sentences (needs a sentence-to-word link, see D7), mastery time-decay, stored review schedules.

## 5. Rules (the numbers are proposals; see decisions D3, D4)
**Counted answers** for a word: the learner's practice/revision answers (`submission_id` not null, any attempt) to published, non-challenge questions linked to that word. Challenge answers are never counted. A multi-word question counts for every word it is linked to.

**Status** from the learner's most recent 5 counted answers (newest first), evaluated in this order:
1. **needs_review**: the newest counted answer is incorrect, **or** at least 2 of the latest 5 are incorrect.
2. **mastered**: at least 3 counted answers, the latest 3 are correct, and at most 1 of the latest 5 is incorrect.
3. **learning**: everything else, including an encountered word with no counted answers yet.

**Last reviewed** = timestamp of the newest counted answer (null if none).

**Due for revision** = words whose status is `needs_review` or `learning` (mastered words are not due; decay is out of scope). A word reviewed correctly in the last 10 minutes is moved to the end of the queue so finishing a session reshuffles it.

**Ranking** (deterministic): status (`needs_review` first), then more incorrect answers among the latest 5, then older `last_reviewed_at` (never-reviewed after reviewed, so known problems come first), then `word`, then `id`.

**Avoiding the same mistakes forever** (§16): the question chosen for a word is its linked, accessible practice question that the learner answered **least recently** (never answered first), and a question appears at most once per response. Priorities update after every answer because everything is derived from stored answers.

**Known limits, stated honestly:** the rule is gameable by repeating a correct answer (retries are unlimited), but mastery earns nothing (no XP, no unlock), so it is advisory; a wrong matching/ordering answer marks all linked words; no time zone or decay.

## 6. Database impact (migration 0006, additive)
New table only; no existing table or row is altered:
```
question_vocabulary(
  question_id  UUID NOT NULL REFERENCES questions(id)  ON DELETE CASCADE,
  vocabulary_id UUID NOT NULL REFERENCES vocabulary(id) ON DELETE CASCADE,
  PRIMARY KEY (question_id, vocabulary_id)
)
INDEX ix_question_vocabulary_vocabulary_id ON (vocabulary_id)
```
- It is **content metadata**, owned by the seed (like question text), so it cascades with content; learner history in `question_answers` keeps its own RESTRICT protection on questions.
- Constraint: the linked question and word must belong to the same unit (enforced by the seed/admin rules and a test; a cross-table DB check is not practical).
- Seed: `QuestionSpec` gains an optional list of word texts; the idempotent seed inserts links by (unit, word) and never deletes admin-added links. The seed is run **only after** 0006 is applied and you approve.
- Downgrade drops only this table. No learner data is created or deleted by the migration. Previewed with `--sql` and verified on a throwaway local PostgreSQL before asking to apply (same procedure as 0004/0005).

## 7. API contracts
All require a signed-in, onboarded learner (401 / 403 disabled / 403 `Onboarding required`). No user ID is accepted. GET endpoints never write.

### `GET /revision?limit=10`  (limit 1..20, default 10)
```json
{
  "summary": {"needs_review": 0, "learning": 8, "mastered": 0, "total_words": 8, "due_count": 8},
  "words": [{"id": "…", "word": "Familie", "status": "needs_review", "last_reviewed_at": "…|null"}],
  "questions": [ <the same answer-free question object as GET /units/{id}/questions> ]
}
```
- `words` are the top `limit` due words in rank order. They carry **no meaning** (matches the §16 mock-up and avoids placing a word's meaning beside a question whose answer it is). Meanings stay on `GET /vocabulary`.
- `questions` are the chosen questions (§5), at most `limit`, practice only, from published content the learner can access (locks and language re-checked). Learners answer them with the existing `POST /questions/{id}/answer`.
- Empty state: no encountered words gives `words: []`, `questions: []`, all counts 0.

### `GET /vocabulary` (extended, additive keys)
Adds `status` (`mastered|learning|needs_review`), `last_reviewed_at`, and `?status=` (same enum, 422 otherwise). Existing params, ordering, fallback and paging are unchanged. The Feature 05 exact-key tests are updated for the two new keys, as was done for the unit summary in Feature 05.

### `GET /dashboard` (extended, additive)
Adds `revision: {due_count, needs_review_count}`. The `revision` key replaces the omission documented in Feature 06.

## 8. Content work (needs your decision, D8)
To make revision meaningful: link the existing 12 practice questions to their words, and add practice questions (single-word multiple-choice or fill-in-the-blank, author-written) so every encountered word has at least one linked practice question. Estimated 2 to 3 per unit, about 6 to 9 in all. English-meaning text I can write; **German correctness needs your review**, as with Feature 04.

## 9. Security and validation
- Every query is filtered by the caller's `user_id`, learning language and published/visible content; locked-unit questions are never offered.
- No answer data: reuse of the allow-listed serializer; the revision payload has no `is_correct`, positions, match keys, option-level correctness or explanations; the scanner runs over `/revision`, `/vocabulary` and `/dashboard`.
- Challenge answers are excluded from every derived field (§3.2), tested by asserting that failed and passed challenge attempts change no word status, `last_reviewed_at` or revision output.
- `limit` and `status` are validated by Pydantic (422); unknown parameters are ignored as elsewhere.
- Read-only: row counts are asserted unchanged after calls.
- Performance: one learner's answers joined to the link table; indexes already exist on `question_answers (user_id, question_id, …)` and the new `vocabulary_id` index. No N+1 (one query for answers, one for words, one for candidate questions).

## 10. Test plan
Mocked (SQLite): link-table constraints and seed idempotency; each status rule (empty, 2-of-5 wrong, newest wrong, 3 correct in a row, mixed windows, boundary of exactly 5); challenge answers (failed and passed) never change status; multi-word attribution; ranking order and tie-breaks; cooldown reshuffle; question rotation (least recently answered, no duplicates); empty and fully mastered states; locked, unpublished, challenge and other-language questions never offered; `GET /vocabulary` filter and new keys; dashboard `revision`; isolation between learners; leak scan; read-only; migration 0006 additive SQL, downgrade and model parity; end-to-end flow answer then status then revision order changes.
Real PostgreSQL (throwaway local cluster, **not Neon**): migration 0006 apply and downgrade, FK cascades, the window-function SQL if used.
After your approval to apply: a live smoke test against Neon with a real sign-in, as for Features 05 and 06.

## 11. Decisions I need from you
| # | Decision | My recommendation |
| --- | --- | --- |
| D1 | Feature 07 scope = mastery + revision (this document); Practice, Translation, Achievements, Admin as 08+ | Yes |
| D2 | Link questions to words with a new `question_vocabulary` table (not a single `vocabulary_id` column on questions) | Yes: many-to-many handles matching and sentence questions |
| D3 | Mastery counts practice/revision answers only, never challenge answers | Yes (avoids reopening the elimination leak) |
| D4 | Status numbers: window of 5; needs_review = newest wrong or 2+ wrong; mastered = 3+ answers, last 3 correct, at most 1 wrong in 5 | Yes, adjustable constants in one place |
| D5 | Revision answers go through the existing `POST /questions/{id}/answer`; **no** `POST /revision/sessions` and no sessions table | Yes: no new write path, derived state, mvp §22 lists endpoints only as examples |
| D6 | Mastery is derived on read (not stored in `user_vocabulary`) | Yes: leaves Features 01-05 untouched |
| D7 | Example sentences: defer (would need a sentence-to-word link) | Defer |
| D8 | Add 6 to 9 practice questions and the links to the seed (you review the German) | Yes |
| D9 | Add `status`/`last_reviewed_at`/`?status=` to `GET /vocabulary` and a `revision` block to `GET /dashboard` (additive) | Yes |
| D10 | `GET /revision` words list omits meanings | Yes |

## 12. Implementation plan (after approval)
1. Update this spec with your decisions.
2. Model `QuestionVocabulary`, migration `0006`, SQL preview, local PostgreSQL verification. **Not applied.**
3. Seed data: word links on `QuestionSpec`, new practice questions, idempotent link insert, seed tests.
4. `services/mastery.py` (pure rules plus the query), `services/revision.py`, schemas, `api/revision.py`; extend `list_vocabulary` and the dashboard.
5. Tests (§10), including a mutation check of the key rules, then the full suite.
6. Report changed files and results, and stop. Applying 0006 and running the seed on Neon wait for your explicit approval, followed by a live smoke test.

---

# 13. Approved decisions and final rules (this section wins)

## 13.1 Decisions
D1 to D10 were approved as recommended in section 11: scope is mastery + revision; a many-to-many `question_vocabulary` table; mastery from practice/revision answers only; the status numbers in 13.2; revision answers use the existing `POST /questions/{id}/answer` (no `POST /revision/sessions`, no sessions table); status is derived on read; example sentences deferred; practice drafts and links added to the seed with German content kept **unpublished** until reviewed; additive keys on `GET /vocabulary` and `GET /dashboard`; `GET /revision` words carry no meanings.

## 13.2 Precise mastery rules
Counted answers for a word: rows in `question_answers` with `submission_id IS NOT NULL` (practice/revision; challenge rows have `challenge_attempt_id` and never count) whose question is **published**, **not a challenge question**, and linked to the word in `question_vocabulary`. The "latest 5" are ordered by `created_at` descending, then `attempt_number` descending, then `id` (the attempt number breaks ties on coarse clocks such as SQLite's one-second timestamps; PostgreSQL `now()` has microsecond precision).

With `recent` = the newest 5 counted answers (newest first) and `wrong` = how many of them are incorrect:
1. **needs_review** if `recent` is non-empty and (`recent[0]` is incorrect **or** `wrong >= 2`);
2. else **mastered** if `len(recent) >= 3` **and** `recent[0..2]` are all correct **and** `wrong <= 1`;
3. else **learning** (this includes an encountered word with no counted answers).

Constants live in one place (`app/services/mastery.py`: `WINDOW`, `NEEDS_REVIEW_WRONG`, `MASTERED_*`). `last_reviewed_at` is the newest counted answer's timestamp (null if none). A word is in scope only if it is encountered (`user_vocabulary`) and its unit, section and course are published in the learner's learning language (the same scope as `GET /vocabulary`).

Examples (newest first): `[]` learning; `[T]`, `[T,T]` learning (insufficient history); `[F]` needs_review; `[T,F,F]` needs_review; `[T,T,T]` mastered; `[T,T,T,F,T]` mastered; `[T,T,F]` learning; `[T,F]` learning; `[T,T,T,T,T,F,F,F]` mastered (older mistakes fall out of the window).

## 13.3 Revision rules (refinements of section 5)
- **Due** = status `needs_review` or `learning`. A due word is **revisable** only if at least one published, non-challenge question linked to it sits in a unit the learner can access (not locked). `due_count`, `words` and the dashboard block count **revisable** words only, so revision never lists a word it cannot ask about. `summary.needs_review / learning / mastered / total_words` count **all** encountered visible words.
- **Ranking:** words answered correctly in the last 10 minutes (cooldown) go last; then `needs_review` before `learning`; then more mistakes in the window; then reviewed words before never-reviewed words; then the longest-ago review first; then word (case-insensitive), word, id.
- **Questions:** walking the ranked words, each word is covered by its linked question that was answered **least recently** (never-answered first, then `sort_order`, then id); a question already chosen for an earlier word (for example a matching question) covers its other words. At most `limit` words and therefore at most `limit` questions; each question appears once. `limit` is 1 to 20, default 10 (422 otherwise).
- `GET /revision` response: `{summary:{needs_review, learning, mastered, total_words, due_count}, words:[{id, word, status, last_reviewed_at}], questions:[<same allow-listed question object as GET /units/{id}/questions>]}`.
- `GET /vocabulary` items gain `status` and `last_reviewed_at`; new `?status=mastered|learning|needs_review` (422 otherwise), applied before paging. `GET /dashboard` gains `revision: {due_count, needs_review_count}` (revisable words, as above).

## 13.4 Seed changes
- `QuestionSpec.words` names the unit's vocabulary words a question exercises; the seed validates that every name is a distinct word of the same unit and inserts links add-only (a re-run never removes a link an admin added).
- The 12 existing published practice questions are linked (a matching question links its four German words); challenge questions are not linked.
- **10 new practice drafts, all unpublished**, appended after each unit's last question (question IDs are positional): Greetings 2 (Guten Tag, Guten Abend), Introductions 3 (kommen, aus, bin), People and Family 5 (Familie, Mann, Frau, Kind, Freund). They reuse only German words and phrases already in the approved seed; the new text is English meanings and explanations, each marked "Draft: unpublished until reviewed." That is more than the 6 to 9 estimated, because the audit showed 10 words with no practice question. Publishing is an admin action after German review; `is_published` is insert-only in the seed, so a re-run never publishes or unpublishes them.
- Until the drafts are published, those 10 of the 25 words are not revisable.

## 13.5 Migration 0006 (additive, NOT applied)
`question_vocabulary(question_id UUID NOT NULL, vocabulary_id UUID NOT NULL, PRIMARY KEY (question_id, vocabulary_id), FK question_id -> questions ON DELETE CASCADE, FK vocabulary_id -> vocabulary ON DELETE CASCADE)` and `CREATE INDEX ix_question_vocabulary_vocabulary_id`. Downgrade drops the index and the table. Verified on a throwaway local PostgreSQL 16.9: applied from 0001 to 0006, `alembic check` finds no model drift, the downgrade then upgrade round trip keeps questions and answers, a duplicate link is rejected by the primary key, deleting a question cascades to its links, and the window-function query, status transitions, filters, revision and dashboard block all behave. Neon has not been touched; applying 0006 and then running `python -m app.seed.content` (links and drafts) both need explicit approval.

## 13.6 Remaining limitations
- Repeating a correct answer can reach `mastered` (retries are unlimited); mastery earns no XP and unlocks nothing.
- A wrong matching answer marks all of its linked words.
- No time decay: a mastered word never becomes due again.
- Days and timestamps are UTC; "last reviewed" has the resolution of the database timestamp.
- Until the 10 drafts are published and reviewed, 10 words cannot be revised and stay `learning`.
- Example sentences and a stored review schedule are not part of this feature.
- Not yet exercised against Neon: the pooler, the window-function SQL on PostgreSQL 18, and a real signed-in `GET /revision`.
