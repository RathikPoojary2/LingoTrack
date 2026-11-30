Implement Feature 05 using the following 8 approved decisions. Update "feature-05-spec.md" first, preserve the existing architecture and Feature 04 behavior unless explicitly changed below, and do not apply migrations or modify Neon without my explicit approval.

Decision 1: Answer Feedback and Retries

- Return "result: "correct"" or "result: "incorrect"" and the author-written explanation.
- Never expose correct answers, answer keys, correct positions, matching keys, or other solution data in responses.
- Practice questions allow unlimited retries.
- Validate answers against server-side question data.

Decision 2: XP Awarding

- Award 10 XP the first time a practice question is answered correctly.
- Award 50 XP for the first successful unit challenge.
- Persist XP awards so retries, duplicate submissions, and concurrent requests cannot award XP more than once.
- Do not add an XP column to the users table. Store the relevant XP award information with the corresponding attempts or answers.

Decision 3: Vocabulary History

- Add "GET /vocabulary?q=&limit=&offset=" to return only words the learner has encountered.
- Include the word, meaning, pronunciation, audio when available, and whether the meaning uses the English fallback.
- Scope results to the user's learning language.
- Use deterministic ordering by word, then ID. Default limit: 50; maximum: 100.
- Defer Mastered/Learning/Needs Review labels and example sentences until the revision feature provides the required question-to-word relationship.
- Before designing the database migration, inspect Feature 04's schema and confirm whether a dedicated vocabulary entity exists. Do not invent an incompatible foreign key.

Decision 4: When a Word Is Encountered

- A word becomes encountered when the learner starts a unit through "POST /units/{id}/start".
- Record the unit's associated vocabulary words when the unit is first started.
- GET endpoints must remain read-only and must not create progress or vocabulary records.
- The start endpoint must be idempotent.

Decision 5: Individual Practice and Batch Challenges

Use these endpoints:

- "POST /units/{id}/start": Start a unit, create progress, and record encountered vocabulary. Return "403" if the unit is locked.
- "POST /questions/{id}/answer": Accept "{ "submission_id": "UUID", "answer": ... }". Practice questions only; return "409" for challenge questions. Return "{ "result": "correct" | "incorrect", "explanation": "...", "xp_awarded": 0, "attempt_number": 1 }", using the actual calculated values.
- "POST /units/{id}/challenge": Accept "{ "attempt_id": "UUID", "answers": [{ "question_id": "...", "answer": ... }] }". Require every published challenge question to appear exactly once; otherwise return "422". Return the attempt number, correct and total counts, percentage, pass status, threshold, XP awarded, next unit when applicable, and per-question results containing only "question_id", "result", and "explanation". Return "409" if the unit has no challenge questions.
- "POST /units/{id}/complete": Allow completion only for units without challenge questions. Return "409" otherwise. Make the operation idempotent.
- "GET /progress?course_id=": Return units in course order with status, attempt count, last score, pass status, and overall course progress.

Use individual submissions for practice and one batch submission at the end of a challenge.

Decision 6: Answer Formats and Validation

The server must determine the question type. The client must not supply or control it.

- Single-choice, image, and listening questions: "{ "option_id": "..." }"
- Tile, ordering, and fill-in-the-blank questions: "{ "option_ids": ["...", "..."] }", in the submitted order.
- Matching questions: "{ "pairs": [{ "left_id": "...", "right_id": "..." }] }". A pair is correct when both options share the stored matching key.

Return "422" for malformed payloads, foreign option IDs, duplicates, incorrect option counts, or answer shapes that do not match the question type. A well-formed but wrong answer must return "incorrect", not a validation error.

Keep all answer keys and internal matching data server-side.

Decision 7: Scoring, Completion, and Retakes

- Determine whether a challenge passes using integer arithmetic: "correct_count * 100 >= pass_threshold_percent * total_count". Do not round before deciding.
- Round the displayed percentage half-up.
- Read the pass threshold from the unit, defaulting to 70%, and snapshot it on each challenge attempt.
- Units without challenge questions receive no score and are completed through "POST /units/{id}/complete".
- Passing a unit is permanent. A later failed retake may update the last score but must not revoke the pass or relock subsequent units.
- Allow unlimited retakes.
- Changes to the threshold must not revoke an existing pass or unlock.

Decision 8: Unit Unlocking and Idempotency

- The first published unit in the first published section of the learner's learning language is always available.
- Every subsequent unit unlocks only after the immediately preceding published unit, across section boundaries, meets its completion requirement.
- Enforce locking on the server. Locked units must return "403" with a safe ""Unit locked"" message from "GET /units/{id}", its questions endpoint, and "POST /units/{id}/start".
- Include "is_locked" and "status" in unit summary/detail responses while preserving existing response fields and published-content/language restrictions.
- Unpublished and other-language content must remain inaccessible regardless of progress.
- Generate UUID idempotency keys on the client. Repeating the same key with the same payload must return the stored result without duplicating attempts, progress, or XP. Reusing a key with a different payload must return "409".
- Use an additive migration for new progress and attempt data. The proposed entities are "unit_progress", "challenge_attempts", "question_answers", and "user_vocabulary", with appropriate foreign keys, uniqueness constraints, indexes, and validation checks. Finalize their relationships only after inspecting the existing Feature 04 schema.
- Do not create fake progress or seed learner attempt data.

Required Workflow and Constraints

1. Update "feature-05-spec.md" with these eight decisions.
2. Inspect Feature 04's existing models, migrations, response schemas, and vocabulary relationships before finalizing the design.
3. Report unresolved schema issues before implementation.
4. After approval of the specification, implement Feature 05 and run the full test suite, including existing Feature 04 tests.
5. Test locking, pass thresholds, retakes, XP deduplication, idempotency conflicts, answer validation for every question type, vocabulary deduplication and language scoping, authentication and onboarding restrictions, unpublished content, user isolation, and answer-leak prevention.
6. Review migration SQL and model/schema consistency. Clearly report what SQLite tests cannot verify about PostgreSQL JSON types, foreign keys, transactions, and concurrency.
7. Report changed files, migration details, test results, and remaining limitations.

Do not apply migration "0004", run database-changing commands against Neon, or start the next feature until I have reviewed the specification, implementation, and migration plan and explicitly approved the database changes.
