# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

**LingoTrack** is a gamified language-learning platform (Learn → Practice → Speak → Revise → Progress) with a learner app and a separate, role-protected admin dashboard.
mjj
The full product spec is [.claude/mvp.md](.claude/mvp.md). It is the source of truth for features, UX, data model and endpoints. Read the relevant section before building a feature, and don't add scope that isn't in it. 

The backend (FastAPI + SQLAlchemy + Alembic on Neon PostgreSQL) lives in `backend/` and covers foundation, Google auth, onboarding, learning content, learner progress, the dashboard API, and vocabulary mastery/revision, practice, interface translation, achievements, settings and the admin API (the whole MVP backend, including Gemini Live speaking). The React + TypeScript + Vite frontend lives in `frontend/` (see `frontend/README.md` and `frontend/DESIGN.md`; run it with `npm run dev`, check it with `npm run check`; its "Fantasy Adventure World" design was done with the UI/UX Pro Max skill installed in `.claude/skills/ui-ux-pro-max`). Per-feature specs are in `.claude/spec/` and take precedence over the roadmap below where they differ (for example the roadmap's `POST /attempts` became the endpoints in `feature-05-spec.md`). Check the live database revision with `python -m alembic current`; do not assume a migration is applied because its file exists.

Commands (run from `backend/`; see `backend/README.md` for setup):
- Tests: `python -m pytest -q` (single test: `python -m pytest tests/test_progress_core.py::test_name`). They use in-memory SQLite and a fake Google verifier, never Neon, so they cannot verify PostgreSQL-specific behavior.
- Run the API: `uvicorn app.main:app --reload`
- Migrations: `python -m alembic upgrade head` (preview SQL first with `python -m alembic upgrade <from>:<to> --sql`). Only apply with the user's explicit approval.
- Seed course content: `python -m app.seed.content` (idempotent; only after the content migration is applied).

## Stack

| Layer | Technology |
| --- | --- |
| Frontend | React.js (learner app and admin dashboard) |
| Backend | FastAPI + Python, Pydantic validation |
| Database | Neon PostgreSQL via SQLAlchemy or SQLModel, with migrations |
| Auth | Google Login (OAuth ID token verified server-side) |
| UI translation | Google Cloud Translation API (cached) |
| Speaking practice | Gemini 3 Live API (optional feature) |

## Development workflow (spec-driven)

The user wants to work in this order. Stick to it.

1. **Spec first.** Before writing code for a feature, write or confirm its spec: endpoints, request/response schemas, DB tables touched, validation rules and acceptance criteria. All of it must trace back to `mvp.md`.
2. **Backend first.** Build the feature's FastAPI endpoints, models and migrations.
3. **Test the APIs.** Write and run automated API tests for the feature, and get them passing before moving on. Don't start the frontend for a feature until its backend tests pass.
4. **Frontend after.** The React work starts only once the backend for that feature is finished and tested.
5. **One feature at a time.** Build features one by one, not everything in one go. Finish a feature (spec → API → tests) before starting the next. When a feature is done, stop and check with the user before moving on.

## 1-week roadmap

The full spec is too large for one week, so the target is a working slice: **one learning language (German), 2–3 units of real content, every feature working end to end.** More content can be added later through the admin dashboard. Section references (§) point to `mvp.md`.

### Backend (Days 1–3)

**Day 1: foundation, auth, onboarding**
- FastAPI scaffold, env config, Neon connection (pooler), Alembic migrations, pytest setup (§21, §23)
- `users` table and `POST /auth/google`, `GET /auth/me`; server-side token verification, new users are never admin (§5)
- `languages` table, seed data, `GET /languages` (§6)
- `user_learning_settings`, `POST /onboarding`, `PUT /onboarding/languages`; server rejects same interface and learning language (§6)
- Tests: fake token rejected, new user not admin, same-language request gets a 4xx, returning user flagged as onboarded

**Day 2: content, attempts, progress**
- Tables: courses, sections, units, vocabulary, vocabulary_translations, sentences, questions, question_options (§21)
- Seed script: German course, Foundation section, 2–3 units, 5–10 words each, sentences, questions of every exercise type (§10–12)
- Read endpoints: `/courses`, `/sections`, `/units/{id}`, `/vocabulary`, `/sentences`, `/units/{id}/questions`; question payloads must not contain correct answers (§22, §23)
- `POST /attempts` (server-side validation, stores attempt, awards XP) and `GET /progress` (configurable pass threshold, next-unit unlocking) (§12, §14)
- Tests: right and wrong answers per exercise type, no answer leaks, unit unlocks only at the threshold

**Day 3: dashboard, practice, revision, vocabulary, translation, admin**
- `GET /dashboard` computed from stored data (§8)
- `user_vocabulary` and mastery calculation; `GET /vocabulary` with Mastered / Learning / Needs Review (§17)
- Revision and Practice endpoints; revision ranks by wrong attempts, recent accuracy and last reviewed date (§15, §16)
- `POST /translations` with `translation_cache` and fallback on failure (§7)
- Achievements tables and awarding logic (§8G)
- Admin APIs with a role check on every route: users, courses, units, vocabulary, questions, `GET /admin/analytics` (§20)
- Tests: admin routes return 403 for learners, revision priorities change after a session, translation failure falls back, analytics match test data
- Day 3 is the heaviest. If it slips, drop admin question and vocabulary editing first (seed scripts cover the content).

**Backend freeze at end of Day 3:** all endpoints tested before any frontend work.

### Frontend (Days 4–6), feature by feature

**Day 4: shell, login, onboarding, dashboard**
- React scaffold, routing, design tokens (colors, rounded cards, mascot), reduced-motion support (§4, §13)
- Landing page and Continue with Google (§4, §5)
- Onboarding: "I speak…", learning language list with the matching option disabled, Beginner A1 step, celebration screen (§6)
- Cached UI translation provider and learner sidebar (§7, §9)
- Dashboard with animated XP/progress from real API data (§8)

**Day 5: Learn path and exercises (core of the product)**
- Learn page with an illustrated path: completed, current, locked (§10)
- Unit flow: introduction → visual vocabulary → audio → sentences → exercises → challenge → results (§11)
- Exercise components, one at a time: drag-and-drop sentence building (with tap-to-select alternative), matching, image selection, fill in the blank, listening, multiple choice (§12)
- Correct/wrong feedback, mascot reactions, XP animation, unit completion celebration (§13, §14)

**Day 6: remaining learner pages and admin UI**
- Practice, Revision (reuses exercise components) and Vocabulary (search and categories) (§15–17)
- Settings: languages, goal, logout; changing learning language keeps old course progress (§18)
- Achievements display (§8G)
- Admin UI: dashboard with charts, users table, basic content management; clear and plain, not game-like (§20)

### Day 7: speaking, polish, release
- Stretch: `POST /speaking/session` with backend token flow and a basic Gemini Live restaurant scenario; otherwise ship a "coming soon" card (§19)
- End-to-end test of the learner journey and the admin path (§25)
- Mobile responsiveness, touch drag-and-drop, bug fixes
- Deployment and secrets check (§23)

### What to cut if behind (in this order)
1. Gemini Live speaking
2. Admin editing screens
3. Extra sections (build only Foundation)
4. Non-German languages
5. Lottie animations (use CSS)

The must-have path is login → onboarding → a unit → XP and unlocking.

## Rules from the spec that are easy to miss

- **Admin role is never granted just because someone signed in with Google.** Check the role server-side on every `/admin/*` endpoint.
- **The same-language restriction is enforced in FastAPI as well as React.** The interface language can't also be the learning language. This applies in onboarding and in Settings.
- **Correct answers must not be exposed** in question payloads before the learner submits. Validate answers on the backend.
- **Core features must work without Gemini or GCP Translation.** Handle their outages gracefully, use a fallback UI language, and rate-limit these costly external calls.
- **UI translation is cached.** Don't call the API on every render. Keep learning-language content separate from interface translation, and store word meanings per interface language in `vocabulary_translations`.
- **Never expose API keys to React,** including Gemini. Use a backend token flow. Secrets come from environment variables.
- **User identity** is unique on the Google subject ID. There are no local passwords.
- **The unit pass threshold is admin-configurable,** not hardcoded.
- **Changing the learning language keeps** the existing progress for the original course.
- **Dashboard, vocabulary status and admin analytics use real stored data,** never hardcoded sample numbers.
- **Use foreign keys, indexes on hot paths** (users, units, attempts, progress), consistent timezone timestamps and the Neon connection pooler.

## Environment notes

- The project sits in a OneDrive-synced folder and isn't a git repository yet. Check with the user before creating large dependency folders (`node_modules`, `.venv`).
