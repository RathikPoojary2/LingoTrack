Feature 03 — User Onboarding

Read "mvp.md" and inspect the existing backend, authentication implementation, database models, migrations, tests, and frontend structure before making changes.

Implement Feature 03 only, following the existing architecture and production-level requirements.

Requirements:

1. After successful Google registration/login, check whether the user has completed onboarding.
2. If onboarding is incomplete, direct the user to onboarding; otherwise, direct them to the dashboard.
3. Let the user select their interface/native language and the language they want to learn.
4. Prevent the learning language from being the same as the interface/native language, both in the UI and backend validation.
5. Ask for familiarity level, with Beginner/A1 as the recommended default, following "mvp.md".
6. Persist onboarding choices in Neon PostgreSQL using SQLAlchemy models and an Alembic migration. Do not use local storage or hardcoded data as the source of truth for user profiles.
7. Ensure users can retrieve their saved onboarding status and preferences after logging in again.
8. Enforce authentication and ownership on every onboarding endpoint. Users must only read or update their own profile. Do not allow users to assign themselves an admin role.
9. Add appropriate validation, error handling, database constraints where practical, and automated tests for success cases, invalid language combinations, unauthenticated requests, and persistence.
10. Keep existing authentication behavior, API contracts, tests, and folder structure intact unless a necessary change is justified.
11. Do not hardcode mock business responses. Keep the implementation compatible with the existing Neon configuration and production deployment.
12. Inspect the actual frontend structure and integrate onboarding into it only if the frontend already exists; do not create a duplicate application.
13. Review "mvp.md" for the exact onboarding requirements and follow it where it is more specific than this prompt.

Before coding, report a concise implementation plan and identify any blocking ambiguity. Then implement Feature 03, run the relevant tests, inspect the migration, and report changed files, test results, and any real-service checks that remain unverified.

Do not run database migrations automatically. Show me the migration and the command to apply it, and wait for my explicit approval before modifying the Neon database.