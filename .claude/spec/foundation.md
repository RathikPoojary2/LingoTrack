Feature 01 — Backend Foundation

Objective

Implement only the foundational backend for the LingoTrack language-learning application.

The technology stack is:

- Python
- FastAPI
- Neon PostgreSQL
- SQLAlchemy or SQLModel
- Alembic for database migrations
- pytest for automated testing

Before making changes

1. Inspect the existing project structure and read "mvp.md" to understand the agreed architecture.
2. Check whether a backend, virtual environment, database configuration, or migration setup already exists.
3. Preserve all existing working functionality and folder structure.
4. Do not recreate files or configurations unnecessarily.
5. If a major architectural decision is unclear, explain the issue before making a potentially breaking change.

Tasks

1. FastAPI application

- Create or complete the FastAPI application entry point.
- Add a health endpoint: "GET /health".
- Return a simple JSON response indicating that the backend is running.
- Configure application startup and shutdown appropriately.
- Add basic request error handling without exposing internal secrets.

2. Environment configuration

- Add environment-based configuration using a suitable settings approach.
- Create a ".env.example" containing placeholder values.
- Ensure ".env", secrets, credentials and database URLs are excluded from Git.
- Never hardcode Neon credentials or API keys.
- Validate required configuration without making unnecessary external API calls during startup.

3. Neon PostgreSQL connection

- Configure the application to connect to Neon PostgreSQL.
- Use SQLAlchemy with an appropriate PostgreSQL driver.
- Read the connection string from an environment variable such as "DATABASE_URL".
- Support Neon's pooled connection URL where appropriate.
- Implement a reusable database session dependency.
- Handle database connection failures clearly.
- Do not require the application to connect successfully to Neon merely to run isolated unit tests.

4. Alembic migrations

- Initialize or complete Alembic configuration.
- Connect Alembic to the application's database configuration.
- Ensure future model changes can be migrated safely.
- Do not create all future MVP tables in this task. Only establish the migration infrastructure.

5. Testing

- Configure pytest.
- Add tests for the health endpoint.
- Add tests for application configuration and database dependency behavior where practical.
- Use mocks or a test database for isolated tests; do not require my production Neon database for routine unit tests.
- Do not claim tests passed unless you actually ran them.

6. Documentation

Create or update the backend README with:

- Prerequisites.
- Environment setup.
- Dependency installation.
- How to run FastAPI locally.
- How to run tests.
- How to create and apply Alembic migrations.
- How to configure the Neon connection securely.

Constraints

- Do not implement Google authentication yet.
- Do not implement onboarding or language selection yet.
- Do not implement frontend pages.
- Do not implement AI agents or Gemini integration yet.
- Do not create placeholder implementations for future features.
- Do not replace the agreed React + FastAPI + Neon PostgreSQL stack.
- Do not rewrite unrelated files.
- Keep the code modular and suitable for future authentication, course content, progress tracking and agent orchestration.

Verification

After implementation:

1. Run the available automated tests.
2. Run an import or application startup check.
3. Check the project for accidental secrets.
4. Inspect the final changes for unnecessary files or unrelated modifications.
5. Report any checks that could not be completed, including missing Neon credentials.

Final report

Summarize:

- Files created or modified.
- Backend structure.
- Commands to install dependencies and run the application.
- Test results.
- Any manual setup I must complete.
- Any remaining issues.

Stop after completing this feature. Wait for my approval before implementing Google authentication.