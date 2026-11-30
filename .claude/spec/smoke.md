Feature 05 migration 0004 has been applied to Neon. Perform a controlled, end-to-end smoke test of Feature 05 against the existing Neon database before starting Feature 06.

First inspect the current configuration, API startup instructions, authentication flow, and existing test setup. Confirm the API is using the intended Neon database without printing credentials or tokens.

Test in order:

1. Real Google sign-in and authenticated /auth/me.
2. Onboarding, if required for the test account.
3. Starting the first available unit.
4. Verifying unit_progress and user_vocabulary records.
5. Submitting one practice answer and checking its response and persisted XP.
6. Replaying the identical submission and confirming no duplicate attempt or XP.
7. Reading GET /progress and GET /vocabulary.
8. Confirming locked-unit enforcement and that responses do not leak answer keys.

Use only a dedicated test account and controlled test data. Do not modify or delete existing learning content, reset the database, rerun seeds, or change the schema. Avoid logging secrets or personally identifiable data.

Do not bypass Google authentication by fabricating a user or token. If real Google credentials or required configuration are unavailable, stop at that step and report the blocker.

Report which checks actually passed, failed, or were not run. If a failure occurs, diagnose it before making changes. Do not start Feature 06 until the smoke-test results have been reviewed.