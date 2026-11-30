Proceed with Features 04 and 05 as separate features, using the six decisions below.

1. Split Day 2 into Feature 04 (content delivery) and Feature 05 (learner progress, scoring, vocabulary history, and unit unlocking).
2. Use a default pass threshold of 70%, configurable per unit. Define rounding and behavior for units without questions.
3. Seed English meanings only for now. When the user's interface language is not English, explicitly mark the English meaning as a fallback. Keep the schema extensible for translated meanings.
4. Create and review the initial German content for accurate grammar, natural phrasing, and A1 suitability. Leave image/audio references empty when assets do not exist.
5. Defer GET /vocabulary until Feature 05, when encounter/progress tracking exists. Do not create a separate GET /sentences endpoint if sentences are already returned through GET /units/{id}.
6. Feature 04 does not implement progress-based unit locking. Implement locking and unlock rules in Feature 05. Continue enforcing publication visibility and server-side authorization in Feature 04.

Security and quality requirements:

- Never expose is_correct, correct_position, answer keys, or equivalent answer data in any learner-facing response, including nested objects.
- Add automated tests that inspect serialized responses recursively for these fields and equivalent answer data.
- Keep seed operations idempotent.
- Keep database migrations additive and show generated SQL for review before applying them.
- Preserve existing authentication, onboarding, role restrictions, folder structure, and API contracts.
- Use production PostgreSQL persistence; distinguish mocked SQLite tests from real Neon and Google verification.
- Do not apply migrations or modify Neon without my explicit approval.

First update the feature specification and implementation plan based on mvp.md. Then implement Feature 04, run the full test suite, review the migration and generated SQL, and report the results. Wait for my approval before applying the migration. Do not start Feature 05 until Feature 04 has been reviewed.