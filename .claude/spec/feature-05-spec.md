Feature 05 — Learner Progress, Scoring, Vocabulary History & Unit Unlocking

1. Objective

Implement Feature 05 for LingoTrack, building on Features 01–04. Learners must be able to record their learning activity, submit answers, receive scores and completion status, revisit encountered vocabulary, and unlock units according to their progress.

This is a backend-only feature. Do not build the React frontend in this feature.

2. Source of Truth

Before implementation, read:

- "mvp.md"
- "feature-04-spec.md"
- "features.md"
- "CLAUDE.md"
- Existing authentication, onboarding, content models, routes, services, schemas, migrations, seed scripts, and tests.

Use "mvp.md" as the product source of truth. Follow the approved decisions in "feature-04-spec.md" and this document unless a conflict is identified. Report conflicts before making assumptions.

3. Implementation Boundaries

- Preserve the existing FastAPI, SQLAlchemy, Alembic, and Neon PostgreSQL architecture.
- Reuse Feature 04's content delivery, publication, language-scoping, and question-validation logic.
- Do not duplicate course, section, unit, or question APIs unnecessarily.
- Keep all progress associated with the authenticated user from the verified session. Never accept a user ID from the request to select whose progress is read or modified.
- Learners must have completed onboarding before using learner progress endpoints.
- Enforce ownership and authorization on the server.
- Do not assign or modify user roles through learner endpoints.
- Do not add mock business responses or use in-memory state as production persistence.
- Do not change existing migrations or rewrite migration history.

4. Progress Data Model

Inspect the existing schema before adding models. Design the smallest appropriate additive schema to persist the following concepts.

4.1 Unit progress

Track, per user and unit:

- Whether the unit has been started.
- Whether it has been completed.
- Whether it has been passed.
- Number of attempts.
- Most recent score and relevant completion timestamps.
- Any additional fields required by "mvp.md".

A learner must not have duplicate progress records for the same unit. Enforce appropriate database uniqueness and foreign-key constraints.

4.2 Answer attempts

Persist submitted answers and evaluation results when required by the existing specification:

- The relevant unit/question.
- The authenticated learner.
- The submitted option or answer in an appropriate representation.
- Whether the answer was correct.
- Attempt and timestamp information.

Store only what is necessary. Do not expose internal correctness fields or answer keys through learner-facing response models. Inspect whether question types need different answer formats before designing the schema.

4.3 Encountered vocabulary

Implement the learner vocabulary history required by "mvp.md":

- Track vocabulary items encountered during learning.
- Associate records with the authenticated learner.
- Avoid duplicate records for the same learner and vocabulary item when the intended behavior is to track a unique encounter.
- Preserve the ability to support review and revision in a later feature.
- Include the user's learning language in scoping decisions, using the existing schema and relationships rather than duplicating data unnecessarily.

Do not invent extra spaced-repetition algorithms or daily-goal features unless "mvp.md" requires them.

5. Answer Submission and Scoring

Inspect Feature 04's question types and answer representation first.

Implement the appropriate authenticated endpoint(s) to submit answers and retrieve progress, following the conventions already used by the API.

Requirements:

- Validate that the unit and question exist, are published, and belong to the learner's selected learning language.
- Reject invalid question IDs, invalid option IDs, malformed answer payloads, and attempts against inaccessible content.
- Evaluate correctness exclusively on the server using trusted stored data.
- Never trust a client-supplied correctness value, score, pass flag, or answer key.
- Prevent clients from modifying another learner's progress.
- Define transaction boundaries so an answer, its evaluation result, and associated progress updates remain consistent.
- Prevent duplicate submissions or retries from corrupting attempt counts or scores. Inspect existing API conventions and propose an idempotency strategy if necessary.
- Do not expose correct answers, "is_correct", "correct_position", "match_key", internal explanations intended for evaluation, or equivalent answer data in learner-facing responses.
- Do not return correctness for unrelated questions or answers.

Pass threshold

The default pass threshold is 70%, configurable per unit using the existing Feature 04 configuration.

Determine passing without rounding:
"correct_answers * 100 >= pass_threshold * total_questions"

Use an appropriate integer representation to avoid floating-point errors.

A unit with no challenge questions has no score and is completed by finishing the lesson, as agreed in Feature 04. It must not be treated as a scored 0% attempt.

Before implementation, clarify how the existing API represents lesson completion and whether answers are submitted individually or in batches. Propose the minimal API contract and document it before coding.

6. Unit Unlocking

Implement progress-based unit locking based on "mvp.md".

Requirements:

- Determine unlock status on the server from the learner's persisted progress and the course/section/unit ordering.
- Do not accept a client-supplied "is_unlocked" or similar value as authoritative.
- Preserve Feature 04's publication and language visibility restrictions.
- Unpublished content must never become accessible just because a unit is unlocked.
- Units from another learning language must remain inaccessible.
- Ensure the initial eligible unit can be accessed by a new learner with no progress.
- Determine what happens after a failed attempt and whether retaking a unit is allowed according to "mvp.md".
- Do not assume that passing a unit permanently prevents future practice unless the specification says so.
- Keep unlocking logic in a shared service so progress and content endpoints can use the same rules.
- If Feature 04's existing response models cannot expose lock state without breaking contracts, propose a backward-compatible extension first.

Document the exact unlocking rule, including first-unit behavior, section boundaries, failed attempts, retakes, and any prerequisite conditions.

7. Vocabulary Endpoint

Implement "GET /vocabulary" as described in "mvp.md" and Feature 04's approved decisions.

Requirements:

- Return vocabulary encountered by the authenticated learner, not every word in the course.
- Scope results to the learner's account and relevant learning language.
- Include only the vocabulary fields needed by the existing product specification.
- Use the learner's interface-language meaning when available; otherwise use the English fallback and expose the existing fallback indicator.
- Do not reveal unpublished content or information from another learning language.
- Use deterministic ordering and appropriate pagination if the expected dataset requires it.
- Do not introduce separate vocabulary data that duplicates existing content unnecessarily.

8. API Security and Validation

Test all relevant endpoints for:

- Unauthenticated requests return 401.
- Authenticated but disabled users return the established 403 response.
- Users who have not completed onboarding receive the established onboarding-required response.
- A learner cannot read, create, update, or delete another learner's progress.
- IDs from unpublished or other-language content cannot be used to submit answers.
- Invalid payloads return the established validation response.
- Request bodies cannot set scores, correctness, pass status, user IDs, roles, or unlock status.
- Errors do not reveal stack traces, SQL, credentials, or internal answer data.

Apply existing error-handling conventions consistently.

9. Automated Tests

Extend the current test suite without weakening existing tests.

Include:

- First-unit unlock behavior.
- Unit remains locked until its prerequisite is satisfied.
- Passing and failing attempts at the exact 70% boundary.
- Custom per-unit pass thresholds.
- Correct behavior for units without challenge questions.
- Multiple attempts and retakes.
- Persistence and reload of progress.
- Progress isolation between two users.
- Answer evaluation for every supported question type.
- Invalid question/option combinations.
- Vocabulary history deduplication and language scoping.
- Interface-language meaning and English fallback.
- Unpublished and cross-language content restrictions.
- Unauthenticated, disabled-account, and incomplete-onboarding cases.
- Duplicate request/retry behavior.
- Transaction consistency when an operation fails.
- Migration SQL and database constraint checks.

Answer-data leakage regression tests

Inspect the serialized response body recursively for every learner-facing endpoint introduced or changed by this feature.

No response may expose:

- "is_correct"
- "correct_position"
- "match_key"
- Answer keys or equivalent correctness fields
- Other learners' submitted answers
- Internal evaluation data not intended for the learner

Include a test payload that deliberately contains forbidden answer data to prove the scanner detects leaks. Do not merely check the top-level response keys.

10. Database Migration and Seed Requirements

- Create a new additive Alembic migration after the current applied revision.
- Do not modify migrations 0001, 0002, or 0003.
- Use appropriate primary keys, foreign keys, uniqueness constraints, indexes, and checks.
- Inspect PostgreSQL-specific behavior, not only SQLite behavior.
- Do not run a migration automatically.
- Do not modify the live Neon database without explicit approval.
- Do not seed fake learner progress or answer attempts into the real database.
- If vocabulary requires no new seed data, do not add unnecessary seed operations.

Provide the migration file, generated SQL, expected schema changes, and exact commands to apply it.

11. Test and Integration Reporting

Run the full existing test suite plus the new tests. Report:

- Total tests passed and failed.
- Files created or modified.
- Endpoints and schemas added or changed.
- Migration revision and generated SQL review.
- Security checks and answer-leakage results.
- Any PostgreSQL behavior that SQLite tests cannot verify.
- Whether real Neon and Google integration was actually exercised.

Never describe mocked Google or in-memory SQLite tests as real-service verification.

12. Execution Sequence

1. Inspect "mvp.md" and the existing implementation.
2. Write a concise Feature 05 plan, endpoint contracts, scoring behavior, and unlock rules.
3. Identify ambiguities and report them before implementation.
4. Implement models, services, schemas, endpoints, migration, and tests.
5. Run the full test suite and review the generated SQL.
6. Report the results and wait for explicit approval before applying the migration.
7. Do not start another feature until Feature 05 has been reviewed.

Feature 05 must integrate cleanly with Features 01–04 and retain the existing project structure and production-oriented design.

---

# 13. Approved decisions (from `feature-05-decisions.md`) and final design

Sections 1–12 above are the requirements. This section records the eight approved decisions and the resulting design. Where they differ, this section wins.

## 13.1 The eight decisions (summary)
1. **Feedback and retries:** answers return `result: "correct" | "incorrect"` plus the author-written `explanation`. No solution data is ever returned. Practice questions allow unlimited retries.
2. **XP:** +10 the first time a practice question is answered correctly; +50 for the first passed challenge of a unit. Persisted with the answer/attempt row (no column on `users`); enforced by partial unique indexes so retries, duplicates and concurrent requests cannot award twice.
3. **Vocabulary history:** `GET /vocabulary?q=&limit=&offset=`, encountered words only, scoped to the learning language, ordered by word then ID, default limit 50, maximum 100. No mastery labels or example sentences yet.
4. **Encountered:** when a unit is started with `POST /units/{id}/start`. GET endpoints never write.
5. **Endpoints:** `POST /units/{id}/start`, `POST /questions/{id}/answer`, `POST /units/{id}/challenge`, `POST /units/{id}/complete`, `GET /progress?course_id=`.
6. **Answer formats:** `{option_id}`, `{option_ids:[…]}` (ordered), `{pairs:[{left_id,right_id}]}`. The server decides the question type. Malformed or foreign input is 422; a well-formed wrong answer is `incorrect`.
7. **Scoring:** `correct_count * 100 >= pass_threshold_percent * total_count` (integers); displayed percent rounds half up; threshold snapshotted per attempt; passes are permanent; unlimited retakes; threshold changes never revoke a pass or unlock.
8. **Unlocking and idempotency:** server-enforced locking (403 `Unit locked`), `is_locked` and `status` added to unit summary/detail, client-generated UUID idempotency keys (same key + same payload replays the stored result; same key + different payload is 409).

## 13.2 Schema inspection (Feature 04) and findings
- A dedicated `vocabulary` entity exists (UUID primary key, belongs to a unit). `user_vocabulary` references `vocabulary.id` directly; no incompatible key is invented.
- `vocabulary` has no language column. The learning language is reached through `unit -> section -> course.language_code`, so no language column is duplicated.
- `questions.is_challenge` and `questions.is_published` identify the published challenge set; `units.pass_threshold_percent` (default 70, CHECK 1..100) holds the threshold.
- Existing contracts that change (additively): `UnitSummary` and `UnitDetail` gain `is_locked` and `status`. Behavior that changes: `GET /units/{id}` and `GET /units/{id}/questions` return 403 `Unit locked` for locked units.

## 13.3 Interpretations made where the decisions are silent (flagged for review)
1. **One sequence per learning language.** Decision 8 speaks of "the first published unit in the first published section of the learner's learning language", so the path is one ordered sequence across the language's published courses, ordered by course level, course slug, section order, unit order. Course boundaries behave like section boundaries. Only the A1 course exists today.
2. **Start required first.** Because only `POST /units/{id}/start` records progress and vocabulary, `answer`, `challenge` and `complete` return **409 `Unit not started`** if the unit was not started. Repeating `start` is safe and also records any vocabulary added to the unit since.
3. **`status` values:** `locked` (not unlocked), `available` (unlocked, not started), `in_progress` (started, requirement not met), `completed` (requirement met, i.e. `passed_at` set). A unit that has been passed stays accessible regardless of later changes.
4. **Completion and passing.** For a unit with challenge questions, `completed_at` is set at the first submitted challenge and `passed_at` at the first passing one. For a unit without challenge questions, `POST /complete` sets both (the requirement is met; there is no score and no pass test).
5. **Idempotency fingerprint.** A SHA-256 `request_hash` of the canonical payload is stored on each answer and attempt so "same key, different payload" can be detected without keeping a second copy of the answer.
6. **Validation boundary for counts.** To avoid leaking solution length, tile answers must contain 1..N option IDs where N is the number of options in the question (otherwise 422); a wrong-length answer within that range is simply `incorrect`. Matching must contain exactly one pair per left item (the number of left items is public), otherwise 422.
7. **Foreign keys to content use `ON DELETE RESTRICT`** so learner history cannot be silently deleted along with content; user deletion cascades.
8. **Vocabulary ordering** is `lower(word)`, then `word`, then `id`, so order does not depend on database collation.
9. **Explanations** are returned for both correct and incorrect practice submissions (they are author text, never solution data). For challenges, explanations and per-question results are released only for a passing attempt (see the challenge feedback rule in 13.4).

## 13.4 Endpoint contracts
All require a signed-in, onboarded user (401 / 403 disabled / 403 `Onboarding required`). IDs come from the path or body, never a user ID.

| Endpoint | Request | Success response | Errors |
| --- | --- | --- | --- |
| `POST /units/{id}/start` | none | progress item (see `GET /progress`) | 404 unknown/unpublished/other-language, 403 `Unit locked` |
| `POST /questions/{id}/answer` | `{submission_id, answer}` | `{result, explanation, xp_awarded, attempt_number}` | 404, 403 locked, 409 challenge question / unit not started / key reused with different payload, 422 bad answer |
| `POST /units/{id}/challenge` | `{attempt_id, answers:[{question_id, answer}]}` | `{attempt_number, correct_count, total_count, percent, passed, pass_threshold_percent, xp_awarded, next_unit, results:[{question_id, result, explanation}] \| null}` (`null` unless passed) | 404, 403 locked, 409 no challenge / not started / key reused, 422 missing/duplicate/foreign question or bad answer |

**Challenge feedback rule (decision 9, supersedes decision 1 for challenges):** `results` is released **only when the attempt passed**. A failed attempt returns the aggregate fields (`attempt_number`, `correct_count`, `total_count`, `percent`, `passed`, `pass_threshold_percent`, `xp_awarded`, `next_unit`) and `"results": null`: no per-question correct/incorrect marking, no question IDs and no explanations. The rule is applied in the single function that builds the response, so a fresh submission and every replay of the same `attempt_id` (including a replay made after a later attempt passed) are identical. Challenge questions cannot be answered through `POST /questions/{id}/answer` (409), and no other endpoint exposes stored per-question results, so there is no second channel. Practice feedback (`POST /questions/{id}/answer`) stays immediate. Retakes, permanent passes, XP, scoring, idempotency and unlocking are unchanged.
| `POST /units/{id}/complete` | none | progress item | 404, 403 locked, 409 unit has a challenge / not started |
| `GET /progress?course_id=` | none | `{courses:[{course_id, title, level, units_total, units_completed, percent_complete, units:[progress item]}]}` | 404 unknown course |
| `GET /vocabulary?q=&limit=&offset=` | none | `{items:[{id, word, pronunciation, audio_ref, meaning, meaning_language, is_fallback}], total, limit, offset}` | 422 bad paging |

A **progress item** is `{unit_id, slug, title, section_id, section_title, status, is_locked, passed, attempts_count, last_score:{correct,total,percent}|null, challenge_question_count}`. `next_unit` is `{id, title}` for the next published unit when the unit is passed, else `null`.

## 13.5 Data model (migration `0004`, additive, after `0003`)
- `unit_progress`: PK `(user_id, unit_id)`; `started_at`, `completed_at`, `passed_at`, `attempts_count`, `last_correct`, `last_total`, `last_attempt_at`, `updated_at`. CHECKs: passed implies completed; counts non-negative; `last_correct <= last_total`; score columns both set or both null.
- `challenge_attempts`: `id`, `user_id`, `unit_id`, `attempt_id` (client key), `attempt_number`, `correct_count`, `total_count`, `passed`, `pass_threshold_percent`, `xp_awarded`, `request_hash`, `submitted_at`. UNIQUE `(user_id, attempt_id)` and `(user_id, unit_id, attempt_number)`; **partial unique index** `(user_id, unit_id) WHERE xp_awarded > 0` (XP once). CHECKs: counts valid; threshold 1..100; **`passed = (correct_count*100 >= pass_threshold_percent*total_count)`**; XP only on a pass.
- `question_answers`: `id`, `user_id`, `question_id`, `submission_id` (practice) or `challenge_attempt_id` (challenge) (exactly one set), `attempt_number`, `answer` (JSONB on PostgreSQL), `is_correct`, `xp_awarded`, `request_hash`, `created_at`. UNIQUE `(user_id, submission_id)` and `(user_id, question_id, attempt_number)`; **partial unique index** `(user_id, question_id) WHERE xp_awarded > 0`. CHECKs: XP only on correct answers.
- `user_vocabulary`: PK `(user_id, vocabulary_id)`, `first_seen_at`.
- No seed data. No fake progress.

## 13.6 Concurrency design
Each submission runs in one transaction. The learner's `unit_progress` row is locked (`SELECT … FOR UPDATE`) while attempt numbers and XP are decided. The unique constraints and partial unique indexes are the backstop: on a conflict the request rolls back, re-checks for an idempotent replay, and otherwise retries with XP recalculated.

## 13.7 What SQLite tests cannot verify
JSONB behavior, `FOR UPDATE` locking, true concurrent requests, foreign-key enforcement (SQLite ignores it by default), and PostgreSQL-specific CHECK/partial-index behavior. These are verified only by the first run on Neon after approval.