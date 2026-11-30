LingoTrack — Complete All Remaining Backend Work in One Pass

Objective

Complete the entire LingoTrack backend in one continuous implementation pass. Features 01–08 have already been implemented, but the remaining backend functionality, content, integration gaps, testing, and production-readiness tasks must now be completed.

Important: Stop using spec-driven development for the remaining backend work. Do not create a new feature spec and wait for my approval after each feature. Inspect the existing project documentation and code, determine what remains, and implement all remaining backend work in this run.

Do not stop after preparing a plan. Continue through implementation, testing, fixing failures, and final verification.

1. Inspect the existing project first

Read and use the existing files as the source of truth:

- "mvp.md"
- Project roadmap and requirements
- "CLAUDE.md" and any repository-level instructions
- Existing Feature 01–08 implementation and tests
- Existing database models, migrations, seed scripts, API routes, authentication, authorization, and configuration
- Existing environment-variable documentation and deployment configuration
- All remaining requirements in the MVP, including optional features explicitly intended to be part of the current MVP

Inspect the actual repository before deciding what remains. Do not assume that a feature is missing merely because its implementation is not obvious from the roadmap.

Create a concise internal checklist of every outstanding backend requirement, then immediately start implementing it. Do not create another feature specification or ask me to approve each feature.

2. Complete every remaining backend feature

Identify and implement all unfinished backend requirements in "mvp.md" and the roadmap, including applicable items such as:

- Translation functionality and integration with the configured translation provider
- Achievements, milestones, and related progress calculations
- Admin APIs, user management, and authorized administrative operations
- Remaining practice categories, question types, and content requirements
- Vocabulary revision and mastery functionality that remains incomplete
- Remaining onboarding, learning progress, course, unit, and dashboard requirements
- Any other required MVP backend endpoint, service, database model, or integration that is not already implemented
- Speaking or Gemini Live API integration only if it is explicitly part of the required MVP scope; otherwise, clearly identify it as optional or deferred

These are investigation targets, not permission to build duplicate implementations. Reuse existing functionality and implement only what the actual requirements and repository establish is necessary.

Content completion

Review the existing German learning content and question bank.

- Review the 10 existing German draft questions and their explanations.
- Remove draft-only explanation markers when the content is genuinely ready for publication.
- Publish only reviewed, valid content.
- Add the missing grammar practice content required by the MVP.
- Ensure practice pools are populated where the requirements call for available questions.
- Validate German text, English meanings, explanations, answer keys, distractors, question types, vocabulary links, and course/unit relationships.
- Ensure every published question has valid answer data and any required media.
- Do not invent unreviewed content and silently mark it as approved.
- Make seed scripts deterministic and safely repeatable without duplicating records.

If content cannot be responsibly finalized from the existing requirements, implement the remaining backend around it and report the exact content decision still required. Do not stop the entire implementation because of a content-review issue.

3. Preserve the existing architecture and behavior

The existing stack is FastAPI/Python, Neon PostgreSQL, Google OAuth, Google Cloud Translation API, and Gemini integrations where required by the MVP.

- Follow the existing folder structure and established coding conventions.
- Reuse existing services, models, authentication, authorization, and API contracts.
- Do not rewrite working features unnecessarily.
- Do not remove working endpoints or break compatibility with existing clients.
- Do not change approved business rules just to simplify implementation.
- Avoid hardcoded responses, fake data, placeholder success responses, and mock integrations in production code.
- Keep secrets in environment variables; never commit credentials or API keys.
- Keep configuration, database access, validation, error handling, and integrations properly separated.
- Use asynchronous operations where appropriate to the existing architecture.
- Add database indexes, constraints, and relationships where justified by the requirements.
- Ensure API responses are consistent, validated, and documented.

4. Authentication, security, and authorization

Verify the entire backend, not just newly added endpoints.

- Validate Google ID tokens correctly.
- Preserve secure JWT and HttpOnly cookie handling.
- Ensure protected endpoints require authentication.
- Enforce roles and permissions on the server.
- Ensure ordinary users cannot access admin-only endpoints or other users' private data.
- Validate request parameters, payloads, identifiers, pagination, and limits.
- Prevent answer-key, correct-answer, and explanation leaks where the learning rules require those details to remain hidden.
- Prevent duplicate XP, duplicate achievements, and repeated submissions from incorrectly changing progress.
- Preserve idempotency and concurrency protections.
- Handle invalid tokens, missing records, unavailable providers, database failures, and rate-limit responses appropriately.
- Avoid exposing stack traces, credentials, or sensitive database details to clients.

5. Database migrations and seed data

Complete all remaining schema and seed changes needed for the backend.

- Inspect the actual database migration history and existing schema first.
- Preserve migration ordering and migration reversibility where practical.
- Use additive migrations wherever possible.
- Make seed scripts idempotent.
- Test migrations against a local PostgreSQL instance where available.
- Test fresh database setup and upgrades from the existing migration state.
- Verify model/schema consistency, foreign keys, constraints, indexes, and transaction behavior.
- Do not delete or reset existing user, learning progress, answer, XP, or vocabulary history.
- Do not use destructive shortcuts to make tests pass.

Neon safety: Never drop, truncate, reset, or delete existing Neon data. Do not apply migrations, modify production records, or run modified seeds against Neon without my explicit approval. Prepare and validate everything locally first. Clearly list the exact commands and changes that require my approval.

6. Complete and validate integrations

Inspect every required external integration and make its behavior real and configurable.

- Google OAuth
- Google Cloud Translation API
- Gemini integrations, if required by the MVP
- Email, notifications, or other providers only if required by the existing requirements
- Neon PostgreSQL connectivity and connection-pool configuration

For each integration:

- Verify environment variables and configuration.
- Implement timeouts, validation, error handling, and sensible failure behavior.
- Avoid silently substituting hardcoded results when a provider fails.
- Use mocks only in automated tests, not as a replacement for production functionality.
- Do not make unnecessary live API calls that consume paid quota.
- Do not claim a live integration was verified unless an actual integration test was run.

If credentials or provider access are unavailable, finish the code and configuration, add appropriate tests, document the required environment variables, and report the live-verification limitation.

7. Automated testing and bug fixing

Run the complete existing backend test suite and add tests for every new or modified behavior.

The latest reported baseline was 624 passing tests, but verify the current repository and actual baseline rather than assuming it is unchanged.

Cover, where applicable:

- Authentication and authorization
- Onboarding and language selection
- Courses, sections, units, and question delivery
- Practice and revision eligibility
- Scoring, XP, streaks, progress, and achievements
- Mastery classification and revision calculations
- Unit completion, challenges, and unlocking
- Translation success and provider failure
- Admin access restrictions
- Database constraints and migration behavior
- Duplicate requests and idempotency
- Concurrent requests and transaction safety
- Empty content pools and missing records
- Invalid inputs, boundary cases, and error responses
- Regression tests for existing Features 01–08

Use the repository's existing test framework and conventions. Use isolated test databases and appropriate mocks for automated tests.

Run the full suite after implementation. Fix failures caused by your changes and rerun the relevant tests and full suite. Do not weaken assertions, delete valid tests, or claim tests passed without actual results.

Where possible, test against local PostgreSQL in addition to SQLite or mocked tests, especially for PostgreSQL-specific constraints, transactions, locking, and concurrency.

8. API and production-readiness checks

- Ensure all required endpoints are registered and accessible through the existing API structure.
- Verify request and response schemas in FastAPI/OpenAPI.
- Verify health and readiness checks.
- Check startup and shutdown behavior.
- Validate environment-variable handling and startup failures.
- Review CORS, cookie settings, allowed origins, and proxy-related configuration.
- Check logging and error responses for sensitive information.
- Verify database connection handling and cleanup.
- Check dependency versions and configuration for obvious deployment problems.
- Update README and environment-variable examples with accurate setup instructions.
- Provide the correct commands for installing dependencies, running migrations, seeding development content, and starting the backend.
- Document required external services, secrets, and deployment settings.

Do not claim public production deployment is complete if no hosting target has been configured.

9. Execution rules

Follow these rules throughout the task:

1. Implement everything remaining in one continuous pass.
2. Do not stop after auditing the repository or producing a plan.
3. Do not create Feature 09, Feature 10, or other feature specs and wait for approval.
4. Do not ask me to approve routine implementation decisions. Follow the existing MVP and make conservative, compatible choices.
5. Do not start implementing a frontend; this task is for the backend.
6. Do not change working business logic or remove existing functionality without a clear requirement.
7. Do not reset the database or delete existing user data.
8. Do not apply migrations or modified seeds to Neon without my explicit approval.
9. Do not fabricate credentials, test users, external API responses, or test results.
10. If a non-destructive decision is straightforward, make the decision and continue.
11. If an external dependency prevents live verification, complete everything possible locally and clearly document the blocker.
12. If one issue is blocked, continue implementing and testing all unrelated remaining work.
13. Do not claim a feature is complete merely because its endpoint exists; verify its implementation and tests.
14. Do not leave known regressions unfixed or hide failures in the final report.

10. Final verification and report

Before finishing, produce a final report containing:

A. Completed functionality

List every remaining backend feature implemented and the key endpoints, services, models, or integrations changed.

B. Previously implemented functionality

Summarize any fixes or regression checks affecting Features 01–08.

C. Test results

Report the actual number of tests passed, failed, skipped, and any relevant PostgreSQL integration-test results. Include the commands executed.

D. Database status

Report the current migration revision, migrations created, seed changes, and whether any changes were applied to Neon. Explicitly confirm that existing Neon data was preserved.

E. Integration status

For each required provider, distinguish between:

- Implemented
- Automated-test verified
- Locally integration-tested
- Live-tested
- Blocked by missing credentials or access

F. Remaining blockers

List only genuine unfinished requirements, external dependencies, or decisions that cannot safely be resolved from the repository. Include exact remediation steps.

G. Run instructions

Provide accurate commands to start the backend, run tests, run local migrations, and seed a development database.

H. Deployment readiness

State whether the backend is:

- Implemented locally
- Fully tested locally
- Ready for Neon deployment
- Actually deployed to the target hosting environment

Do not conflate these statuses.

Definition of done

The task is complete only when all implementable backend requirements in the existing MVP and roadmap have been addressed, the entire backend test suite has been run, regressions have been fixed, required content and integrations have been handled, and remaining external or approval-dependent blockers have been clearly documented.

Start by inspecting the repository and then proceed directly into implementation. Do not stop to ask me to approve a new specification or an intermediate feature. Finish the entire remaining backend in this run, subject to the database safety restrictions above.