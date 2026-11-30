Feature 02 — Google Authentication

Objective

Implement Google OAuth authentication for LingoTrack using the existing FastAPI backend and Neon PostgreSQL foundation.

Before making changes

1. Read "mvp.md" and inspect the existing backend implementation.
2. Review Feature 01 and reuse its configuration, database session, error handling and project structure.
3. Do not recreate the application or replace existing infrastructure.
4. Preserve all existing tests and working endpoints.

Requirements

1. Google authentication

- Implement "POST /auth/google".
- Accept a Google identity credential using a documented request schema.
- Verify the Google ID token on the backend using a trusted Google verification library.
- Validate the token's signature, issuer, expiration and audience against the configured Google OAuth client ID.
- Reject invalid, expired or incorrectly targeted tokens.
- Never trust a user ID, email address or admin role supplied by the frontend without server-side verification.
- Never log tokens or secrets.

2. User persistence

Create the initial "users" SQLAlchemy model and its Alembic migration.

Include appropriate fields for:

- UUID primary key.
- Unique Google subject ID ("google_sub").
- Name.
- Email.
- Profile picture URL.
- Role.
- Account status.
- Created timestamp.
- Last active timestamp.

Use database constraints and appropriate indexes.

New users must always receive the learner role. A user must never become an admin automatically through Google registration.

Handle repeat logins using the verified Google subject ID rather than relying only on email.

3. Authentication session

Implement a secure session or access-token strategy appropriate for this web application.

- Protect authenticated endpoints.
- Do not expose Google client secrets or private credentials to React.
- Do not store sensitive credentials in source code.
- Document token expiry, validation and logout/session behavior.
- If using cookies, configure appropriate Secure, HttpOnly and SameSite attributes for the deployment environment.
- Do not introduce an unnecessarily complex refresh-token system unless required by the chosen design.

4. Current user endpoint

Implement "GET /auth/me".

It should return the authenticated user's permitted profile fields and whether onboarding has been completed, where that state is available.

Do not return sensitive internal fields or authentication tokens in the profile response.

5. Configuration

Add any required Google OAuth client ID and authentication settings to environment-based configuration and ".env.example".

Do not place actual credentials in ".env.example".

6. Tests

Add tests covering:

- Invalid and expired Google credentials are rejected.
- A new user is created with the learner role.
- Repeat login does not create duplicate users.
- The authenticated user can access "/auth/me".
- Unauthenticated access to protected endpoints is rejected.
- A frontend-supplied admin role cannot grant admin access.
- Existing Feature 01 tests continue to pass.

Use mocked Google verification and an isolated test database for routine tests. Clearly distinguish mocked tests from a real Google login or real Neon integration test.

Constraints

- Do not implement onboarding yet.
- Do not implement courses, vocabulary, exercises or AI agents yet.
- Do not implement frontend pages unless a minimal contract change is necessary; prioritize the backend.
- Do not change the agreed React + FastAPI + Neon PostgreSQL stack.
- Do not modify unrelated files.

Completion report

Report the files changed, migration details, configuration steps, commands to run tests and actual test results.

Stop after Feature 02 and wait for approval before continuing.