# LingoTrack Backend

FastAPI + SQLAlchemy + Alembic on Neon PostgreSQL. The backend is feature complete for the MVP: Google sign-in, onboarding,
course content, learner progress and XP, dashboard, vocabulary mastery and revision, practice, interface translation,
achievements, settings, Gemini Live speaking practice and the role-protected admin API. The React frontend is not part of
this repository yet (see **What is not included**).

**Quick start (development):**

```powershell
pip install -r requirements-dev.txt          # inside a virtual environment
Copy-Item .env.example .env                  # then fill in DATABASE_URL, GOOGLE_CLIENT_ID, JWT_SECRET
python -m alembic upgrade head               # create / update the tables  (changes the database named in .env)
python -m app.seed.content                   # German A1 course, 13 achievements (safe to re-run)
uvicorn app.main:app --reload                # http://127.0.0.1:8000/docs
python -m pytest -q                          # full test suite (never touches Neon)
python -m app.cli grant-admin --email you@example.com   # after you have signed in once with Google
```

Use a development database (a separate Neon branch, or a local PostgreSQL such as
`DATABASE_URL=postgresql://user@localhost:5432/lingotrack`), not the production one, for experiments.

## Prerequisites

- Python 3.10 or newer. On **3.10.0 exactly**, newer pydantic releases fail to import, which is why `requirements.txt` pins `pydantic==2.10.6`. Any later 3.10.x, 3.11 or 3.12 is fine, and you can bump the pins then.
- A Neon project with a database (needed to run the app against a real database, not to run tests).

## Environment setup

All commands run from the `backend/` folder.

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
```

The project lives in a OneDrive-synced folder. To avoid syncing thousands of files, create the virtual environment outside it (for example `python -m venv C:\venvs\lingotrack`) and activate that one instead.

## Install dependencies

```powershell
pip install -r requirements-dev.txt
```

(`requirements.txt` has runtime dependencies only.)

## Configure Neon securely

1. In the Neon console, open your project and copy two connection strings:
   - **Pooled** (host contains `-pooler`) goes in `DATABASE_URL`. The running app uses it.
   - **Direct** (no `-pooler`) goes in `DATABASE_URL_DIRECT`. Alembic uses it, because migrations don't work reliably through the pooler. If you leave it unset, Alembic falls back to `DATABASE_URL`.
2. Copy the template and fill it in:
   ```powershell
   Copy-Item .env.example .env
   ```
3. Never commit `.env`. The root `.gitignore` excludes it, and `.env.example` holds placeholders only.
4. Set the auth values (see **Google authentication** below): `GOOGLE_CLIENT_ID` and `JWT_SECRET` are required, and the app will not start without them.
5. Plain `postgresql://` URLs from Neon work as they are. The app rewrites them to use the `psycopg` driver.

Startup validates that `DATABASE_URL` is set and is a PostgreSQL URL. It does not connect to Neon, so the app starts even when the database is unreachable. Requests that need the database return `503` with a generic message and never include connection details.

## Run the API locally

```powershell
uvicorn app.main:app --reload
```

Check it at http://127.0.0.1:8000/health (process is up) and http://127.0.0.1:8000/ready (database reachable AND at the schema revision this code needs). Interactive docs are at http://127.0.0.1:8000/docs.

## Run tests

```powershell
python -m pytest -q
```

Tests never touch Neon. They use a dummy `DATABASE_URL`, an in-memory SQLite database, a fake Google verifier and a fake translation provider (the test configuration blanks `GOOGLE_TRANSLATE_API_KEY`, so no test can spend quota). SQLite cannot verify PostgreSQL-specific behavior (`GROUP BY` expression matching, `SELECT ... FOR UPDATE`, concurrency); those were checked separately on a throwaway local PostgreSQL. To run one test: `pytest tests/test_health.py::test_health_returns_ok`.

## Database migrations (Alembic)

Alembic reads its URL from the app settings (`alembic/env.py`), not from `alembic.ini`. Add each new model module to the import list in `alembic/env.py` so autogenerate can see it.

```powershell
# Create a migration after changing models
alembic revision --autogenerate -m "describe the change"

# Review the generated file in alembic/versions/, then apply it
alembic upgrade head

# Roll back one step
alembic downgrade -1

# Show the current revision / history
alembic current
alembic history
```

| Revision | Adds |
| --- | --- |
| `0001` | `users` |
| `0002` | `languages` (seeded with 10 languages), `user_learning_settings` |
| `0003` | course content tables (courses, sections, units, vocabulary, sentences, questions, options) |
| `0004` | learner progress: `unit_progress`, `challenge_attempts`, `question_answers`, `user_vocabulary` |
| `0005` | `user_learning_settings.daily_goal_xp` |
| `0006` | `question_vocabulary` (links questions to the words they practise) |
| `0007` | `translation_cache` |
| `0008` | `achievements`, `user_achievements`, `user_learning_settings.notifications_enabled` |

All migrations are additive and reversible. Apply with `python -m alembic upgrade head` (it changes the database named by `DATABASE_URL_DIRECT`/`DATABASE_URL`, so check `python -m alembic current` first). Preview the SQL without touching any database: `python -m alembic upgrade <from>:<to> --sql`. **Seed data is separate**: `python -m app.seed.content` loads the course content and achievement definitions and is idempotent; it never changes a publication flag it does not own (see **Content and the seed**).

## Google authentication

### Configuration
- `GOOGLE_CLIENT_ID`: the OAuth 2.0 **Web** client ID from Google Cloud Console (APIs & Services > Credentials). The backend only needs the public client ID to verify ID tokens. Do not put the client secret anywhere in this project.
- `JWT_SECRET`: at least 32 random characters, used to sign session tokens. Generate: `python -c "import secrets; print(secrets.token_urlsafe(48))"`.
- `ACCESS_TOKEN_EXPIRE_MINUTES` (default 60), `COOKIE_SECURE` (default `true`; set `false` only for plain-http local dev), `COOKIE_SAMESITE` (default `lax`).

### Flow
1. The React app obtains a Google ID token (Google Identity Services) and sends `POST /auth/google` with `{"credential": "<id token>"}`. Any other field, such as `role`, is rejected with 422.
2. The backend verifies the token with `google-auth`: RS256 signature against Google's published keys, issuer (`accounts.google.com`), expiry, and audience equal to `GOOGLE_CLIENT_ID`. It also requires a Google-verified email. Failures return `401 Invalid Google credential`. If Google's keys can't be fetched it returns `503`.
3. The user is looked up by the verified Google `sub` (never by email). New users are always created with role `learner`; no code path grants admin at sign-in. Name, email, picture and `last_active_at` are refreshed on each login.
4. The backend sets an `HttpOnly` session cookie (`lingotrack_session`) holding a signed JWT with only `sub`, `iat` and `exp`.

### Session behavior
- **Expiry:** the session lasts `ACCESS_TOKEN_EXPIRE_MINUTES` (60 by default), then the user signs in with Google again. There is no refresh token.
- **Validation:** every protected request verifies the JWT signature (HS256 only) and expiry, then loads the user from the database. Role and status always come from the database, never from the token. Disabled accounts get `403`.
- **Logout:** `POST /auth/logout` clears the cookie. Tokens are stateless, so a copied token stays valid until it expires; keep the lifetime short.
- **Cookie:** `HttpOnly` (not readable by JavaScript), `SameSite=Lax`, `Secure` unless disabled for local dev. If the React app is served from a different site than the API, you will need `COOKIE_SAMESITE=none` with `COOKIE_SECURE=true` and CORS configured for credentials; that is a frontend-phase decision.

### Endpoints
| Method | Path | Auth | Result |
| --- | --- | --- | --- |
| POST | `/auth/google` | none | 200 user profile + session cookie; 401 invalid credential; 403 disabled; 422 bad body; 503 Google unavailable |
| GET | `/auth/me` | cookie | 200 profile (`id`, `name`, `email`, `picture_url`, `role`, `created_at`, `last_active_at`); 401 if not signed in |
| POST | `/auth/logout` | none | 204, cookie cleared |

`/auth/me` and `POST /auth/google` also return `onboarding_completed` (see Onboarding below).

### What the tests cover
- **Mocked:** endpoint tests use a fake Google verifier and an in-memory SQLite database.
- **Real verification code, local keys:** `tests/test_google_verification.py` runs the real `verify_google_id_token` against tokens signed with a throwaway RSA key (audience, issuer, expiry, signature, email checks).
- **Not covered by automated tests:** a real Google sign-in and a real Neon database. Do this manually once: run the API, obtain a real ID token for your own `GOOGLE_CLIENT_ID` (for example with a small test page using Google Identity Services, or the future React button; tokens from Google's OAuth Playground use Google's client ID and will be rejected), send it to `POST /auth/google`, call `/auth/me`, and check the row in Neon.

## Onboarding

After signing in, the client reads `onboarding_completed` from `POST /auth/google` or `GET /auth/me`: `false` means show onboarding, `true` means go to the dashboard. Onboarding is saved in Neon (never in local storage). A row in `user_learning_settings` means the user has completed onboarding.

| Method | Path | Auth | Result |
| --- | --- | --- | --- |
| GET | `/languages` | none | Active languages with `is_interface_language` / `is_learning_language` flags, ordered for display; includes the "I speak ..." sentence for interface languages |
| GET | `/onboarding` | cookie | `{onboarding_completed, settings, recommended_level}`; `settings` is null until completed |
| POST | `/onboarding` | cookie | 201 saved settings. Body: `interface_language`, `learning_language` (codes such as `en`, `de`), optional `level` (CEFR `A1`..`C2`, default `A1`). 409 if already completed |
| PUT | `/onboarding/languages` | cookie | Change languages (and optionally level) after onboarding. 409 if onboarding isn't completed |

Rules enforced on the server and in the database:
- The learning language must differ from the interface language (API check plus a database CHECK constraint). Returns 422.
- The interface language must be flagged `is_interface_language` and the learning language `is_learning_language`, and both must be active.
- Every route acts on the signed-in user only; there is no user id in any path or body, and unknown fields (for example `role`) are rejected with 422.
- Level is a CEFR value; Beginner / A1 is the recommended default and is the only value the UI needs to offer for now.

The language list lives in the `languages` table (seeded by migration `0002`) and is the source of truth; new languages are added there, not in code.

## Learning content (Feature 04)

Full spec: `.claude/spec/feature-04-spec.md`. All endpoints are read-only and need a signed-in user who has completed onboarding (otherwise 401, or 403 `Onboarding required`). Content is scoped to the user's learning language and only published content is visible; anything else returns the same 404.

| Method | Path | Result |
| --- | --- | --- |
| GET | `/courses`, `/courses/{id}` | Published courses in your learning language; detail includes sections and units |
| GET | `/sections?course_id=`, `/sections/{id}` | Sections with their published units |
| GET | `/units/{id}` | Introduction, vocabulary and sentences (meanings in your interface language, `is_fallback: true` when English is used instead), `pass_threshold_percent`, `challenge_question_count` |
| GET | `/units/{id}/questions?challenge=` | Published exercises. Options are shuffled by the server. **Answer data is never returned** (`is_correct`, `correct_position`, `match_key` and explanations stay in the database) |

Since Feature 05 these responses also carry `is_locked` and `status` on every unit, and `GET /units/{id}` and `/units/{id}/questions` return `403 Unit locked` until the previous unit is completed (see **Progress** below).

### Loading the course content
The migration creates tables only. Load the German A1 content separately, after applying migrations:

```powershell
python -m app.seed.content
```

It is idempotent: running it again changes nothing. The seed file owns the learning text, so editing `app/seed/content_data.py` and re-running updates words, sentences, prompts, options and explanations. Admins own **publication flags (`is_published`), media/illustration references and each unit's `pass_threshold_percent`**: these are set only when a row is first created and are never overwritten by a re-run, so re-seeding cannot republish hidden content, unpublish content, or wipe audio/image references. (Options of a seeded question that are no longer in the seed file are removed, so add custom exercises as new questions rather than as extra options on seeded ones.)

Listening and image-selection questions are seeded **unpublished** because there are no audio/image assets yet, and the seed refuses to run if any question is marked published without its required media. To publish one later, set its media references and `is_published` directly (or through the admin API, `PATCH /admin/questions/{id}/publish`); the seed will leave them alone.

## Progress, scoring and vocabulary history (Feature 05)

Full spec and approved decisions: `.claude/spec/feature-05-spec.md` (section 13). Every endpoint needs a signed-in, onboarded learner and acts on that learner only; scores, correctness, pass status and lock state are computed on the server and can never be sent by a client (request bodies reject unknown fields).

| Method | Path | Result |
| --- | --- | --- |
| POST | `/units/{id}/start` | Idempotent. Creates your progress row and records the unit's vocabulary as encountered. 403 `Unit locked` |
| POST | `/questions/{id}/answer` | Body `{submission_id, answer}`. Practice questions only. Returns `{result, explanation, xp_awarded, attempt_number}` (+10 XP the first time a question is answered correctly) |
| POST | `/units/{id}/challenge` | Body `{attempt_id, answers:[{question_id, answer}]}` with an answer for every published challenge question. Returns counts, `percent`, `passed`, the threshold used, `xp_awarded` (+50 on the first pass), `next_unit`. Per-question `results` (`result` + `explanation`) are included **only when the attempt passed**; a failed attempt, and any replay of it, returns `results: null` |
| POST | `/units/{id}/complete` | Only for units without challenge questions. Idempotent |
| GET | `/progress?course_id=` | Units in order with `status` (`locked`, `available`, `in_progress`, `completed`), attempts, last score, and overall course progress |
| GET | `/vocabulary?q=&limit=&offset=` | Words you have encountered (your learning language only), ordered by word then id; default limit 50, maximum 100 |

**Answer formats** (the server decides the question type): `{"option_id": "..."}` for choice, image and listening questions; `{"option_ids": ["...", "..."]}` in order for tile, ordering and fill-in-the-blank questions; `{"pairs": [{"left_id": "...", "right_id": "..."}]}` for matching, with one pair per left item. Malformed, foreign or duplicate option ids return 422; a well-formed wrong answer returns `"incorrect"`. Solution data is never returned.

**Scoring:** a challenge is passed when `correct * 100 >= pass_threshold_percent * total` (exact integers, no rounding; default threshold 70, configurable per unit and snapshotted on each attempt). The displayed percent rounds half up. A pass is permanent: a later failed retake only changes the last score, and later threshold changes never revoke a pass or unlock. Retakes are unlimited.

**Unlocking:** the first published unit is always available; every later unit unlocks when the previous published unit (across section boundaries) has met its requirement. A failed attempt keeps the next unit locked. Units without challenge questions are completed with `POST /complete`.

**Idempotency:** `submission_id` / `attempt_id` are UUIDs generated by the client. Repeating a request with the same key and payload returns the stored result without adding attempts or XP; reusing a key with a different payload returns 409. Each submission is one transaction, with unique constraints and partial unique indexes guaranteeing XP is awarded once.

**Migration `0004`** (tables `unit_progress`, `challenge_attempts`, `question_answers`, `user_vocabulary`) is additive and seeds nothing. The tests use in-memory SQLite (with foreign keys enforced) and a fake Google verifier; they cannot verify PostgreSQL JSONB behavior, `SELECT ... FOR UPDATE` locking or genuinely concurrent requests.

## Dashboard (Feature 06)

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/dashboard` | Read-only home screen data for the signed-in, onboarded learner: welcome block, `xp_total`, streak (`current`, `longest`, `active_today`), daily goal (`target_xp`, `earned_today_xp`, `met`), overall course progress, the continue-learning unit with section progress, and a preview of the next 5 units |

- **XP earned today and activity today are different.** XP comes from stored `xp_awarded` (+10 first correct practice answer per question, +50 first passed challenge per unit). A day counts for the streak if the learner has a correct practice answer or any submitted challenge attempt (failed ones included), so a repeated correct answer or a failed challenge continues the streak but earns no XP, and a wrong practice answer is neither.
- Days are **UTC**. The daily goal is `user_learning_settings.daily_goal_xp` (default 20, range 10-500); changing it is a later Settings feature.
- `revision` (words due, needing review) and `achievements` (earned count, three most recent, closest unearned) are read-only summaries; the dashboard never awards anything.
- **Migration `0005`** only adds `daily_goal_xp` (additive, existing rows get 20). Preview with `python -m alembic upgrade 0004:0005 --sql`; apply only with explicit approval.

## Vocabulary mastery and revision (Feature 07)

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/revision?limit=` | Read-only. `summary` (words per status, `due_count`), the top due `words` (no meanings) and an answer-free set of practice `questions` for them. Limit 1-20, default 10. Answer the questions with `POST /questions/{id}/answer` |
| GET | `/vocabulary?status=` | Now also returns `status` (`mastered`, `learning`, `needs_review`) and `last_reviewed_at`; `?status=` filters before paging |
| GET | `/dashboard` | Now also returns `revision: {due_count, needs_review_count}` |

- **Status** comes from the latest 5 practice/revision answers to published practice questions linked to the word: needs review if the newest is wrong or 2+ are wrong; mastered with 3+ answers, the latest 3 correct and at most 1 wrong; otherwise learning. **Challenge answers never count** (their per-question outcome is hidden after a failed attempt).
- Questions are linked to words in the `question_vocabulary` table (migration `0006`, additive). The seed adds links only (it never removes a link an admin added). The 10 practice questions that started as drafts were reviewed and are published in the seed; on a database created before that (such as the current Neon database) they remain unpublished until `python -m app.cli publish-seeded --apply` or the admin API publishes them.
- A due word is only listed if a published, unlocked practice question exists for it.

## Practice (Feature 08)

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/practice` | Categories (`mixed`, `vocabulary`, `translation`, `grammar`, `speaking`) with how many exercises each has right now. `speaking` is a fixed "coming soon" placeholder (`available: false`) |
| GET | `/practice/{category}?limit=` | Up to `limit` (1-20, default 10) answer-free questions for `vocabulary`, `translation`, `grammar` or `mixed`. Unknown categories and `speaking` are 404; an empty pool is 200 with `questions: []` |

- Read-only. Answer the questions with the existing `POST /questions/{id}/answer` (same scoring, +10 XP once per question, idempotency and mastery).
- Categories come from the question type: vocabulary = multiple choice, image selection, listening, matching; translation = drag-and-drop, sentence ordering; grammar = fill in the blank; mixed interleaves the three. There is no stored category.
- Only published, non-challenge questions of units you have unlocked **and started** are offered, in your learning language. Never-answered questions come first, then the least recently answered.
- `GET /practice` lists Speaking as available (`available: true`) when a Gemini key is configured, otherwise as "coming soon" (see **Speaking practice**).
- Grammar has 5 fill-in-the-blank practice questions (Introductions and People and Family) in a freshly seeded database; Revision uses the same unlocked-and-started rule.

## Interface translation (Feature 09)

| Method | Path | What it does |
| --- | --- | --- |
| POST | `/translations` | Body `{language, keys?}`. Returns the interface texts of the closed catalog in an interface language (`hi`, `kn`, `ta`, `te`; `en` returns the source). Signed-in users only; onboarding is not required |

- **Clients send catalog keys, never text.** The catalog (`app/services/ui_strings.py`) holds the English UI strings; learning content (words, sentences, questions) can never be sent to the translator.
- **Cached in `translation_cache`** (migration `0007`, additive), so Google is called only for strings not seen before. Cache hits are always served.
- **Never an error from the provider:** if translation is unavailable (no key, outage, timeout, bad output) the affected keys come back in English with `status` `partial` or `fallback` and `fallback_keys`, and nothing is cached for them.
- Rate limited per user (10 requests per minute, 429 with `Retry-After`) and the provider is paused for 60 seconds after a failure (both in-process).
- Set `GOOGLE_TRANSLATE_API_KEY` (a Cloud Translation key restricted to that API) in `backend/.env` to enable real translation; it is optional and server-side only. Tests use a fake provider and never contact Google. The real Google call was verified live (all four languages, cached, fallback and rate limit); the quality of the machine translations has not been reviewed by a native speaker.

## Achievements

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/achievements` | Awards anything newly reached (idempotent), then lists every active achievement with `earned`, `earned_at`, `current`, `threshold`, `percent` |

- 13 definitions are seeded (`achievements` table): first correct answer, 10 and 25 correct answers, 100 and 250 XP, first unit and 3 units passed, 3 and 7 day streaks, 10 and 25 words met, 5 words mastered, a perfect challenge. Each names a `metric` computed from stored rows (never from client input) and a threshold.
- Awarding runs after learning activity (start, answer, challenge, complete) as a best-effort step that can never break the learner's answer, and when `GET /achievements` is opened. `user_achievements` has a composite primary key, so repeats, retries and simultaneous requests cannot create a duplicate or move `earned_at`. Earned achievements are never revoked.
- `GET /dashboard` shows a read-only summary (`achievements`: earned count, three most recent, the closest unearned one) and never awards anything.

## Settings

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/settings` | Google account info (name, email, picture), interface and learning language, level, `daily_goal_xp`, `notifications_enabled` |
| PUT | `/settings/preferences` | Change `daily_goal_xp` (10 to 500) and/or `notifications_enabled` (strict types, at least one field) |

Languages and level change through `PUT /onboarding/languages` (same-language rule enforced; existing course progress is kept). Logout is `POST /auth/logout`. `notifications_enabled` is stored only: this backend sends no notifications.

## Speaking practice (Gemini Live)

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/speaking/scenarios` | The scenarios (`restaurant` today) and `available` (false when no Gemini key is configured) |
| GET | `/speaking/options` | Everything the setup screen needs, built from the **language catalogue** (every active language: code, English and native name, flag, writing script, whether voice is supported and what is documented) plus the scenarios (7), the CEFR levels, the learner's saved defaults and `available` |
| POST | `/speaking/session` | Body `{"scenario": <id>, "language"?: <catalogue code>, "level"?: A1..C2}`; nothing else is accepted. Without `language` the saved learning language is used, as before. Returns a **one-use ephemeral token**, the WebSocket URL, the model, the first `setup_message`, audio formats, the two expiry times, the chosen language and level, and the opening cue |
| POST | `/speaking/feedback` | End-of-session review: body `{language, level, scenario, duration_seconds (0-3600), turns (max 60, 600 characters each)}`. Returns real duration and learner-turn counts plus, from one text-model call, useful phrases, corrections, improved sentences and a next-practice tip. Limited to 10 per learner per hour. Never stored or logged |

**How it works.** The permanent key (`GEMINI_LIVE_API_KEY`) never leaves the server and is never logged. For each session the backend asks Google for a one-use token (`POST v1beta/auth_tokens`) that already contains the whole session setup: the model, audio output, input/output transcription and a system prompt built from the learner's learning language, interface language and level for the chosen scenario. Because the setup is part of the token, the browser cannot change the model or the instructions: this was verified live (a client that sent a "pirate" instruction still got the German waiter). The browser then opens `websocket_url?access_token=<token>`, sends `setup_message`, and streams 16 kHz 16-bit PCM audio in; replies arrive as 24 kHz PCM with text transcriptions. The token is valid for 20 minutes (reconnect with session resumption inside that window) and must be used to open the socket within 2 minutes.

- **Privacy:** only language names and the CEFR level go into the prompt, never the learner's name, email or any free text.
- **Cost control:** 5 sessions per learner per hour and 20 per rolling day (429 with `Retry-After`). A failed token request does not use up the allowance. The limits live in this process, so they apply per instance; for several instances add a shared store.
- **Failure behavior:** with no key, or if Google is unreachable or rejects the request, `POST /speaking/session` answers `503 {"detail":"Speaking practice is currently unavailable"}`; it never fabricates a session. Learn, Practice, Revision, Vocabulary, Settings and Admin do not depend on it.
- **Configuration:** `GEMINI_LIVE_API_KEY` (optional) and `GEMINI_LIVE_MODEL` (default `gemini-3.8-live`, validated as a plain model id).
- **Languages.** The speaking language is chosen per session from the catalogue (`GET /speaking/options`), validated server-side (unknown or inactive = 404, not documented for the Live API = 422 before any token or allowance is used) and **never changes the learner's saved learning or interface language**. Google's native-audio models infer the spoken language and cannot be given a language code, so the language is enforced by the session instructions (reply only in that language and its normal script, never switch to English on their own, explain in the interface language). `verified_by_lingotrack` is `false` for every language: the capability status is only "documented by Google" (https://ai.google.dev/gemini-api/docs/live-guide lists all ten current catalogue languages, read on 2026-10-18), because no live audio check has been run per language. Google publishes one list, not separate guarantees for recognition, spoken audio and transcript accuracy.
- **Feedback and pronunciation.** Duration and turns are real; the review needs `GEMINI_API_KEY` (text model) and otherwise reports `available: false`. Pronunciation is never scored. No speaking history is stored (no table, no migration): storing it would need a new table and your approval; the endpoints take no session id, so there is nothing to read across users.
- **Not included:** the browser audio client lives in the frontend (`frontend/src/features/speaking`). The backend only issues the token and the session description.

## Admin API

Every route under `/admin` sits behind the `require_admin` dependency: 401 without a session, 403 for learners and for disabled admins. The role is read from the database on every request (the token carries no role, and a forged role claim grants nothing), signing in with Google never creates an admin, and no API route can grant admin. The test suite walks every `/admin` operation in the OpenAPI schema, so a new route that forgets the check fails.

| Area | Endpoints |
| --- | --- |
| Overview and analytics | `GET /admin/overview`, `GET /admin/analytics?days=` (new and active users per day, popular learning languages, unit and course completion, practice answers, exercise performance, hardest questions; all aggregated from stored data, UTC days) |
| Users | `GET /admin/users?q=&status=&role=&limit=&offset=`, `GET /admin/users/{id}` (XP, streak, progress), `PATCH /admin/users/{id}/status` (enable or disable a learner; not yourself, not another admin) |
| Languages | `GET/POST /admin/languages`, `PATCH /admin/languages/{code}` (English stays active; a language in use or with published courses cannot be switched off) |
| Courses | `GET/POST /admin/courses`, `GET/PUT /admin/courses/{id}`, `POST /admin/courses/{id}/sections`, `PUT /admin/sections/{id}`, `POST /admin/sections/{id}/units`, `PUT /admin/units/{id}` (includes `pass_threshold_percent`) |
| Vocabulary and sentences | `GET/POST /admin/units/{id}/vocabulary`, `PUT /admin/vocabulary/{id}`, `GET/POST /admin/units/{id}/sentences`, `PUT /admin/sentences/{id}` (an English meaning/translation is required) |
| Questions | `GET/POST /admin/questions`, `GET/PUT /admin/questions/{id}`, `PATCH /admin/questions/{id}/publish` |

Questions are validated with the same structural rules the seed uses (exactly one correct option, matching pairs, a blank in fill-in-the-blank, a distractor tile, audio for a published listening question, images for a published image-selection question); publishing re-validates, option ids are kept when sent back so stored learner answers stay meaningful, and vocabulary links must belong to the question's unit. There are **no delete routes** on purpose: learner history is protected by RESTRICT foreign keys, so content is retired by unpublishing it. Admin responses include answer data; learner responses never do.

## Operations

```powershell
python -m app.cli grant-admin --email you@example.com    # the person must have signed in with Google once
python -m app.cli revoke-admin --email you@example.com   # refuses to remove the last active admin
python -m app.cli publish-seeded                         # dry run: reviewed seed questions still unpublished in this database
python -m app.cli publish-seeded --apply                 # publish exactly those (each re-validated first)
```

These change whichever database `DATABASE_URL` names. `publish-seeded` also lists a seeded question an admin retired on purpose (it cannot tell the difference), so read the dry run first.

## Content and the seed

`python -m app.seed.content` loads the German A1 course (25 words, 16 sentences, 46 questions) and the achievement definitions. The seed **owns text** (words, prompts, options, explanations, thresholds) and updates it in place; admins **own** publication flags, media references, the pass threshold and achievement activation, which the seed only sets when it creates a row. Therefore, re-seeding an existing database updates corrected text but does not publish anything: use `publish-seeded` or the admin API for that. 42 questions are published; the four that need audio or pictures (three listening, one image selection) stay unpublished until their media exists. The 15 questions added in the backend-completion pass (10 reviewed practice questions and 5 grammar fill-in-the-blank questions) were reviewed by the assistant, not a native German speaker; see `.claude/spec/content-review.md`.

## Production readiness

- `GET /health` is liveness. `GET /ready` returns 200 only when the database answers and `alembic_version` equals this code's migration head; otherwise 503 `{"status":"unavailable"}` or `{"status":"schema_mismatch"}` (generic bodies, no details). Point the platform's readiness probe at `/ready`.
- Errors: unexpected failures return `500 {"detail":"Internal server error"}` and database failures `503 {"detail":"Database temporarily unavailable"}`; stack traces, connection strings and provider messages are logged server-side only.
- Cookies: HttpOnly session cookie (`lingotrack_session`), `SameSite=lax` by default, `Secure` unless `COOKIE_SECURE=false` (plain-http development only).
- CORS: off by default (same-origin). To serve a separate React origin set `CORS_ALLOWED_ORIGINS=https://app.example.com` (comma separated, never `*` because the API uses credentials). A cross-site frontend also needs `COOKIE_SAMESITE=none` with `COOKIE_SECURE=true`.
- Behind a proxy or load balancer run uvicorn with `--proxy-headers --forwarded-allow-ips=<proxy address>`.
- Rate limiting exists for the two costly external calls: `POST /translations` (10 requests per user per minute, 60 s provider back-off) and `POST /speaking/session` (5 per hour, 20 per day per learner). Both are in-process, so they apply per instance.
- Start command: `uvicorn app.main:app --host 0.0.0.0 --port $PORT` after `python -m alembic upgrade head`. Startup validates configuration only (no database or provider call), so the process starts even when Neon is unreachable and `/ready` reports it.

## Environment variables

See `.env.example` (every setting is listed and a test enforces it). Required: `DATABASE_URL`, `GOOGLE_CLIENT_ID`, `JWT_SECRET` (32+ characters). Optional: `DATABASE_URL_DIRECT` (migrations), `GOOGLE_TRANSLATE_API_KEY` (interface translation; without it translations fall back to English), `GEMINI_LIVE_API_KEY` and `GEMINI_LIVE_MODEL` (speaking practice; without a key it is unavailable), `CORS_ALLOWED_ORIGINS`, `COOKIE_SECURE`, `COOKIE_SAMESITE`, `ACCESS_TOKEN_EXPIRE_MINUTES`, `APP_ENV`, `APP_NAME`, `SESSION_COOKIE_NAME`. No secret is committed; `.env` is git-ignored.

## Integration status

| Integration | Implemented | Automated tests | Live-tested | Notes |
| --- | --- | --- | --- | --- |
| Neon PostgreSQL | yes (pooled URL for the app, direct URL for migrations) | SQLite plus a local PostgreSQL 16 | yes: migrations 0001 to 0007, seed, all earlier features through a real sign-in | Migration 0008 and this pass's seed are **not applied to Neon** |
| Google OAuth sign-in | yes (server-side ID-token verification, HttpOnly JWT cookie) | fake verifier | yes (real account, several sessions) | |
| Google Cloud Translation | yes (v2 REST, key in a header, cache, fallback, rate limit) | fake provider, mocked `requests` | yes: hi, kn, ta, te, cached, fallback, rate limit | Translation quality not reviewed by a native speaker |
| Gemini Live (speaking) | yes (ephemeral-token flow, locked scenario prompt, limits) | fake provider, mocked `requests` | **yes**: a signed-in `POST /speaking/session` on Neon, a real WebSocket session with German audio and transcript, one-use token enforcement, and the instruction lock | Optional feature; every other feature works without it |
| Email / notifications | **no** | n/a | n/a | Not required by the MVP; only a stored preference exists |

## What is not included

- The React frontend (learner app and admin dashboard).
- The browser side of speaking practice (microphone capture, audio playback); the backend only issues the token.
- Hosting: there is no Dockerfile, CI or platform configuration, so nothing is deployed anywhere except the Neon database.
- Native-speaker review of the German content and of the machine translations.

## Layout

```
backend/
  app/
    main.py            app factory, CORS, /health, /ready, startup/shutdown
    cli.py             operator commands (grant-admin, publish-seeded)
    core/              settings (pydantic-settings), safe error handlers, session tokens
    api/               one router per area; admin_*.py are all behind require_admin
    services/          business rules (progress, submissions, mastery, revision, practice, dashboard,
                       achievements, translations, admin_*), question rules, Google token verification
    schemas/           request/response models (learner schemas are allow-lists without answer data)
    models/            SQLAlchemy models        db/   Base, session, insert-if-absent helper
    seed/              idempotent course and achievement seed (content_data.py, achievements_data.py)
  alembic/versions/    migrations 0001 to 0008
  tests/               pytest suite (SQLite, fake Google, fake translation provider)
```

## Course content

`python -m app.seed.content` seeds six A1 courses: German (10 units) and Spanish, French, Italian, Japanese and English (6 units each, meanings in Hindi; English also Kannada, Tamil and Telugu). Language tables live in `app/seed/content_*.py` and are turned into validated exercises by `app/seed/content_builder.py`. Idempotent, deterministic ids, publication flags insert-only. Run it against Neon only with explicit approval. See `.claude/spec/content-review.md`.

## Email automation

Event-driven, responsive HTML emails (with a plain-text part) sent through a provider abstraction. Resend is the one real
provider. Nothing is sent until you configure it: with `EMAIL_PROVIDER=disabled` (default) events are recorded as `skipped`.

Events: `user.registered` (welcome), `learning.milestone_reached`, `learning.course_completed`,
`learning.streak_milestone_reached`, `learning.inactive` (scheduled). There is no verification or security email because
sign-in is Google-only (Google reports verified addresses) and there are no passwords.

**Setup** (all settings are documented in `.env.example`): create a Resend account, verify a sending domain (SPF/DKIM), then set
`EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM` (an address on that domain) and `APP_BASE_URL` (the public URL of the
React app). The React app must serve `/api` (the existing proxy convention) so the one-click unsubscribe header works.

**Gmail SMTP instead of Resend** (`EMAIL_PROVIDER=smtp`). Suited to testing and low volume. Setup, all in `backend/.env`
(placeholders only here, never commit real values):

    EMAIL_PROVIDER=smtp
    SMTP_HOST=smtp.gmail.com
    SMTP_PORT=587
    SMTP_USERNAME=your.address@gmail.com
    SMTP_PASSWORD=your-16-character-app-password
    EMAIL_FROM=LingoTrack <your.address@gmail.com>
    APP_BASE_URL=https://app.example.com

1. In your Google Account turn on 2-Step Verification, then create an **app password** (Security, App passwords). Use that,
   never your normal Google password. Workspace admins may need to allow app passwords.
2. `EMAIL_FROM` must be that same Gmail address (Gmail rewrites any other From). Gmail caps daily sending (roughly 500
   recipients for a personal account), so it is not for bulk mail.
3. The connection uses STARTTLS on port 587 and verifies the server certificate and host name; if the server does not offer
   STARTTLS nothing is sent, and credentials are never sent before TLS. Port 465 (implicit TLS) is rejected at startup.
4. **What status means with SMTP:** a message is "accepted" once Gmail's server takes it. SMTP gives no delivery receipt and
   bounces arrive as ordinary mail that this app does not read, so SMTP sends are never shown as delivered, bounced or
   complained (the admin Email screen says so). A wrong address is normally accepted and bounces later out of sight. Only an
   immediate permanent refusal marks a send failed and suppresses that address.
5. SMTP has no idempotency key. Each message gets a Message-ID derived from its outbox row, and every event is recorded once,
   but if the connection drops after the server received the message a retry can deliver it twice; those failures say so in the
   outbox. Daily-quota errors from Gmail are retried later; wrong credentials are not retried.
6. The outbox, retries with backoff, daily caps, per-user switches, unsubscribe links and suppression work exactly as with Resend.
   The Resend webhook and adapter are unchanged and remain available.

Test without sending anything: the automated tests use a fake SMTP client. To see what would be sent,
`python -m app.cli_email preview --out ./email_previews`. To send ONE real sample email (only when you choose to):
`python -m app.cli_email send-test --to you@example.com --template welcome --yes-send-real-email`.

**Webhooks** (delivered / bounced / complained, Resend only): in Resend add `https://<your-api-host>/email/webhooks/resend`, subscribe to
`email.delivered`, `email.bounced`, `email.complained`, and put the signing secret in `RESEND_WEBHOOK_SECRET`. Without it the
endpoint rejects every request and statuses stay at "accepted" (never claimed as delivered).

**Worker and schedule** (run from `backend/`):

    python -m app.cli_email run                 # send queued / due-for-retry mail; run every few minutes
    python -m app.cli_email inactivity --apply  # queue inactivity reminders; run once a day (omit --apply for a dry run)
    python -m app.cli_email preview --out ./email_previews   # render every template with SAMPLE data (no database, no sending)
    python -m app.cli_email send-test --to you@example.com --template welcome --yes-send-real-email   # one real sample email

**Consent.** Learning emails (achievements, streaks, course completion, reminders) are ON for every learner by default, including
existing users with no stored choice: nobody is asked at sign-up. A learner can switch either kind off under Settings, turn off the
Notifications switch, or use the unsubscribe link (and one-click header) in every email; any of these stops all further learning
email at once. The one-time welcome email is treated as an account message
(a single getting-started note with no promotion); to switch it off set `EMAIL_DISABLED_TEMPLATES=welcome`. This is an
engineering position, not legal advice: check the rules that apply to your audience before enabling the provider.

Right after the request commits, a small thread pool sends the email (`EMAIL_DISPATCH=thread`); the `run` worker is the safety
net for retries, crashes and restarts. Learners manage learning email under Settings, or with the unsubscribe link in each
email; admins see delivery status, errors and template previews under Admin, Email.
