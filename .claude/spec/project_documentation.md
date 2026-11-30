LingoTrack --- Project Documentation Blueprint
Goal
Generate a complete, beginner-friendly guide to the actual LingoTrack
repository. Explain the project structure, what every meaningful file
does, how features work end-to-end, the technologies and techniques
used, how to run and test the application, and how the pieces connect.
This is a blueprint and execution prompt, not a claim that the
repository has already been inspected. Claude Code must verify all file
paths, routes, commands, schemas, features, and implementation status
from the current source code. Never guess.
Project context to preserve
The known architecture includes React + TypeScript frontend,
FastAPI/Python backend, Neon PostgreSQL, Alembic migrations, Google
authentication, learning lessons/progress/practice/revision/vocabulary,
Gemini Live speaking, admin screens, and an Email Agent. Verify current
details from the repository before documenting them.
History Adventure was abandoned from the frontend, while its
backend/database objects were retained. Do not reintroduce it into
learner navigation or delete its retained code/tables. Email migration
0010 was reported as applied to Neon. Do not modify the database,
apply migrations, run seeds, send email, enable an email provider, or
alter external accounts while generating documentation.
Documentation principles
For every important concept or file, explain: 1. Simple meaning ---
beginner-friendly description. 2. Why LingoTrack uses it. 3. Exact
file path(s). 4. How it works, step by step. 5. A small
example from the actual code where useful. 6. How to test or verify
it, using a verified command or manual procedure.
Explain acronyms the first time they appear. Distinguish clearly between
implemented, partially implemented, planned, disabled, abandoned in the
frontend, and unverified functionality. Do not claim a feature works
just because a specification or dependency exists.
Required topics
1. Project overview and architecture
- Explain the product and major user journeys.
- Draw a Mermaid architecture diagram based on the actual source.
- Explain browser, frontend, backend, database, AI providers, email
  provider, and background worker boundaries.
- Show how requests and data move between layers.
2. Complete repository map and file-by-file catalogue
- Generate a real directory tree, excluding generated folders such as
  .venv, node_modules, caches, and build output.
- Explain every meaningful first-party source, config, test,
  migration, script, and documentation file.
- Include each file's purpose, important classes/functions/components,
  who imports or calls it, related routes/tables, and tests.
- Identify entry points and trace imports/call sites.
- Distinguish active code from unused, legacy, generated, and
  specification-only files. Do not call a file unused based on its
  name alone.
- Include a "Start Here: 15 Most Important Files" list for beginners.
- For very large asset folders, describe categories rather than
  listing every binary file.
3. Frontend guide
Inspect the actual React/TypeScript setup, routing, layouts, state, API
clients, auth, forms, validation, CSS/design system, assets, error
states, audio/microphone handling, and environment variables. Create a
verified page/route table: route, component, purpose, APIs, auth/role
requirements. Explain the lifecycle: user action → component handler →
API client → HTTP request → backend response → state update → render.
4. Backend guide
Inspect the FastAPI entry point, routers, Pydantic schemas, services,
database models, dependencies, middleware, config, errors, logging, and
authorization. Create an actual API inventory: method/path, purpose,
authentication, role/ownership rules, request/response schemas,
implementation file, tests. Explain each concept simply and show how
endpoints connect to services.
5. Database guide
Explain the actual PostgreSQL tables, relationships, keys, indexes,
constraints, transactions, ORM, Alembic, and seed process if present.
Create a verified entity-relationship diagram, table catalogue, and
migration history. Check active migration status only if it can be done
safely and read-only; otherwise mark it unverified. Never print database
URLs/credentials. Never modify Neon, run migrations, or seed data during
documentation work.
6. Feature walkthroughs
Trace each feature from UI through API and service to database/provider,
based on evidence: - Authentication and onboarding - Language
selection - Lessons, questions, answers, scoring, completion - Progress,
XP, streaks, achievements - Practice, vocabulary, revision, mastery -
Speaking with Gemini Live - Admin portal and publishing - Email Agent:
outbox, templates, retries, consent, unsubscribe, suppression, worker,
SMTP/Resend provider abstraction - History Adventure only as retained
backend/database functionality; clearly note it is absent from the
active learner frontend
For each feature include purpose, user journey, exact files, APIs,
tables, business rules, sequence diagram, failure/fallback behavior,
tests, and limitations.
7. AI and agent techniques
Inventory techniques actually used, not merely mentioned in
docs/dependencies. Investigate Gemini API/Live, streaming, prompts,
structured outputs, LangGraph, retrieval-augmented generation (RAG),
embeddings/vector search, tool calling, retries, validation, speech
recognition, text-to-speech, and post-session feedback. For each: simple
definition, reason for use, implementation files, inputs/outputs, actual
status, limitations, and tests. Explicitly state when a technique is
planned or not active.
8. External integrations and configuration
Create a table: service, purpose, calling code, environment variable
names only, failure behavior, quota/cost considerations. Never include
secret values or full .env contents. Explain why VITE_ frontend
variables are browser-visible and how to keep server secrets private.
9. Setup, run, test, debug
Derive all commands from real package scripts, README, dependency files,
and CLI source. Explain prerequisites, Python virtual environment,
backend dependencies, frontend dependencies, local configuration,
starting frontend/backend, lint/type-check/build/tests, worker commands,
dry runs, and common errors. Use Windows PowerShell examples where
appropriate. Use placeholders for credentials. Do not ask the user to
paste secrets into chat.
10. Testing and quality
Explain unit/integration/end-to-end tests, fixtures, mocks, and
provider/database dependencies. Inventory test files and what each
tests. Record current test results only if actually rerun or present as
evidence; label historical results as historical.
11. Security and production readiness
Explain authentication vs authorization, resource ownership, input
validation, output sanitization, secret handling, .gitignore, browser
environment variables, cookies/session, rate limits, HTTPS/CORS, email
consent, retries, idempotency, migrations, logging redaction, and
dependency risks. Separate confirmed issues from possible risks. Do not
fix them during documentation generation.
12. Diagrams and glossary
Create Mermaid sequence diagrams for verified flows: - Google sign-in -
Onboarding - Answering a question and updating progress - Starting a
speaking session and receiving a response - Revision - Email event →
outbox → worker/provider - Admin publishing content
Create a beginner glossary for API, endpoint, component, hook, router,
schema, ORM, migration, transaction, OAuth, session/JWT, dependency
injection, event, outbox, retry, idempotency, WebSocket/live connection,
LLM, prompt, token, embedding, vector search, RAG, agent, graph node,
and mock.
13. Learning path and known issues
Provide a beginner learning sequence with exact files to read and a safe
small exercise at each stage. Add an evidence-based known-issues table:
issue, evidence, impact, recommendation, priority, approval needed. Do
not silently fix issues.
Required output files
Create docs/project-guide/ and generate:
- README.md --- documentation index and reading order
- 01-system-overview.md
- 02-repository-map.md
- 03-frontend-guide.md
- 04-backend-guide.md
- 05-database-guide.md
- 06-feature-walkthroughs.md
- 07-ai-and-agent-techniques.md
- 08-integrations-and-configuration.md
- 09-run-test-and-debug.md
- 10-security-and-production.md
- 11-sequence-diagrams.md
- 12-glossary-and-learning-path.md
- 13-known-issues-and-roadmap.md
- FILE_CATALOG.md --- complete meaningful first-party file catalogue
Claude Code execution prompt
Act as a senior engineer and patient technical teacher. Read this
blueprint, repository instructions, and the current LingoTrack source.
Perform documentation generation only.
1. Inspect the repository tree in batches; exclude generated folders
   and secrets.
2. Trace imports, routes, schemas, service calls, models, migrations,
   tests, and provider integrations.
3. Verify every technical claim against actual source.
4. Generate all listed files with simple explanations, accurate paths,
   and Mermaid diagrams.
5. Cross-check file paths, commands, endpoints, environment variable
   names, migration claims, and test counts.
6. Search the generated documentation for secrets and remove any
   accidental exposure.
7. Report files created, areas inspected, test commands/results if
   safely run, and anything unverified.
Strict safety rules
- Documentation only: do not refactor, rename, delete, or edit
  application source code.
- Do not change database schemas, apply migrations, run seeds, or
  write to Neon.
- Do not send email or enable any email provider.
- Do not call live paid AI APIs solely for documentation.
- Do not create/revoke keys or change external accounts.
- Do not reintroduce History Adventure in the frontend or delete its
  retained backend/database objects.
- Do not expose .env values, API keys, tokens, private data, or
  credentials.
- Do not claim tests passed unless they were run.
- If the repository is too large, inspect in batches and track
  coverage instead of silently skipping files.
Final check: every required documentation file exists, the file
catalogue covers all meaningful first-party files, diagrams match code,
referenced commands and paths are verified, and no secrets appear in the
docs.