# LingoTrack frontend

React + TypeScript + Vite single-page app for LingoTrack: a public landing page, the learner game (onboarding, dashboard, adventure
map, lesson player with a speaking drill, practice, revision, vocabulary, achievements, settings, conversation partner) and a plain admin
area. It talks only to the existing FastAPI backend in `../backend` and changes nothing there.

Design: see [DESIGN.md](DESIGN.md) (UI/UX Pro Max). Product spec: `../.claude/mvp.md`.

## Run it

```bash
cd frontend
npm install
cp .env.example .env.local        # then set VITE_GOOGLE_CLIENT_ID (same value as the backend GOOGLE_CLIENT_ID)
npm run dev                       # http://localhost:5173
```

Start the backend in another terminal (`cd backend && uvicorn app.main:app --port 8000`). In development the Vite server forwards
`/api/*` to the backend, so the browser sees one origin: no CORS setup and the session cookie just works. `http://localhost:5173` must be
an authorised JavaScript origin of the Google OAuth client for the Google button to work.

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 5173 (proxies `/api` to the backend) |
| `npm run build` | Type-check and production build into `dist/` |
| `npm run typecheck` / `npm run lint` | TypeScript and ESLint |
| `npm test` | Vitest unit and flow tests (mocked `fetch`, no network) |
| `npm run check` | All of the above in one go |
| `npm run e2e:public`, `e2e:signed-in`, `e2e:speaking`, `e2e:world` | Real-browser checks, see [e2e/README.md](e2e/README.md) |

## Environment variables (all public; Vite ships `VITE_*` to the browser)

| Variable | Purpose |
| --- | --- |
| `VITE_API_BASE_URL` | API base. `/api` in development (proxied). In production the full API URL, then the backend must allow this origin (`CORS_ALLOWED_ORIGINS`, and `COOKIE_SAMESITE=none` + `COOKIE_SECURE=true` if the sites differ) |
| `VITE_GOOGLE_CLIENT_ID` | Public Google OAuth client id |
| `VITE_DEV_API_TARGET` | Dev only: where `/api` is forwarded (default `http://localhost:8000`) |

No secret is ever read by the browser code (a test enforces this): the session is an HttpOnly cookie, the Google Translate and Gemini
keys stay on the server, and the conversation partner uses a one-use token from `POST /speaking/session`.

## Structure

```
src/
  api/        client.ts (fetch wrapper, ApiError, 401 handling), endpoints.ts (typed calls), types.ts (backend schemas)
  auth/       AuthProvider, Google sign-in button, route guards
  i18n/       locales/en.ts + hi.ts (complete catalogs), provider, visitor language, backend-catalog fallback for other languages
  sound/      optional sound effects (Web Audio synth), off by default, mute toggle
  ui/three/   real-time 3D (three.js + React Three Fiber + drei, lazy, SVG fallback): world/ = the dashboard learning world, Showcase3D = crystal and Lumo
  ui/         mascot (Lumo, 10+ states), fantasy world scenes (worlds.tsx) + icons, waveform, loading/error/empty states, progress, toasts, confetti, XP pop
  features/
    landing/  public page, sample lesson, language preview, adventure map preview, login
    onboarding/  app/ (dashboard, HUD, practice, revision, vocabulary, achievements, settings)
    learn/    adventure map, unit overview, lesson player
    exercises/  choice deck, matching board, tile builder, question input/runner (every question type)
    speaking/ SpeakDrill (in-lesson drill), phrase comparison, speech helpers, Gemini Live client + conversation page
    admin/    separate Admin Portal: kingdom dashboard, users, languages (flags, course completeness), courses and units (with add section / unit / word forms), questions, vocabulary, analytics
  styles/     tokens, shared UI, pages, game, admin
  test/       Vitest tests
e2e/          Playwright checks, API solver and the local scratch-backend launcher
```

## What is built, and how it maps to the backend

- **Auth**: Continue with Google (GIS ID token) to `POST /auth/google`; HttpOnly cookie; `GET /auth/me`; expired sessions return the
  learner to `/login` with an explanation; logout.
- **Learner**: onboarding, dashboard, a persistent XP/streak/goal HUD, the three-region fantasy world map (also on the dashboard) (every unit and its lock state
  come from `GET /courses/{id}`), unit overview, lesson player, practice, revision (collectible word cards), vocabulary, achievements,
  settings, speaking.
- **Lesson stages**: briefing, words, **Say it** (speaking drill), sentences, practice, challenge, rewards (a stage tracker shows where
  you are). A failed challenge shows only the score (the server returns no per-question results); retakes use a new `attempt_id`, and
  retrying after a network error reuses it. Units without a challenge finish through `POST /units/{id}/complete`.
- **Question types** (all seven the backend serves): multiple choice, image selection, listening, drag and drop, sentence ordering, fill in
  the blank, matching, each with its own interaction (see DESIGN.md). Answers are only ever marked by the server.
- **Speaking drill** (`features/speaking/SpeakDrill.tsx`): the tutor says one of the unit's own sentences with the device voice; the
  microphone is requested **only after the learner presses Speak**; a waveform shows while listening; the browser's speech recognition
  (Web Speech API, `de-DE`) reports what it heard; the app compares that text with the phrase and shows match / close / different, the
  expected phrase and the missing words. Handled: blocked microphone, missing device, no speech, network failure, interruption,
  unsupported browser (an honest self-check, never a claimed success). **It is practice only**: the backend has no speaking-score
  endpoint and the Gemini Live session is locked to a restaurant role-play, so no XP or progress is created and nothing is sent to the
  backend. The recognised text depends on the browser vendor's speech service.
- **Conversation partner** (`/app/speaking`): the existing Gemini Live session (one-use token, locked scenario), now with Lumo states.
- **Admin** (shown only to admins; every request is also authorised by the server): overview and analytics, users (search, detail,
  enable/disable with the server's guard rails), languages (on/off flags), courses and units (publish, pass threshold), questions
  (search, inspect with answers, publish/unpublish). The admin area stays plain and English-only.

## Localization

- `src/i18n/locales/en.ts` is the source of truth (about 400 interface strings: navigation, controls, feedback, errors, hints,
  accessibility labels). `hi.ts` provides **complete natural Hindi** for every key (TypeScript and a test enforce identical keys and
  placeholders, and that Hindi values are Devanagari). Hindi comes from the frontend catalog: no network call and no machine translation
  on render. The landing page has an EN / हिन्दी switch; signed-in learners use the interface language saved in Settings.
- Other interface languages (Kannada, Tamil, Telugu) fall back to English, except the ~21 strings the backend's closed catalog can
  translate (`POST /translations`, cached for a day). They are **not** translated in the frontend yet.
- The learning language is kept separate: German words, phrases and sentences are never translated; their meanings come from the backend
  (`vocabulary_translations`). The seed now includes Hindi meanings for every word and sentence.
- **Remaining Hindi gap**: question prompts and explanations (for example "What does "zwei" mean?") are stored in English only, one
  language per question, so they stay English on a Hindi screen. Fixing that needs per-language question text in the backend (a schema
  change that needs your approval). The Hindi UI text is drafted by Claude and still needs native-speaker review.

## Course content (backend seed, prepared, not applied to Neon)

The course showed three units because only three were seeded (nothing was filtered or unpublished by the backend or the frontend). The
seed now defines 10 German A1 units in three sections: Greetings, Introductions and People and Family (existing, ids unchanged), then
Numbers, Food and Drink, Around the House and Days and Time (Everyday Life), and Places in Town, At the Café and Simple Conversations
(Out and About): 89 words, 51 sentences, about 180 published questions of every exercise type, Hindi meanings throughout. All of it passes
the backend's question rules and is listed in `../.claude/spec/content-review.md`. It is authored and reviewed by Claude, not by a native
speaker. **Nothing has been applied to Neon**: running `python -m app.seed.content` there would add the new sections, units and questions
(already published in the seed) and the Hindi translations without touching existing rows or learner data; that needs your explicit
approval. Locally (scratch PostgreSQL) the upgrade path from the old three-unit seed was verified.

## Known gaps (backend or scope) - nothing here is faked

1. Question prompts and explanations are English-only (see Localization). Kannada, Tamil and Telugu interface text is not translated.
2. **`GET /languages` does not say which languages have a course.** Onboarding can pick a language without a published course (today only
   German has one); the map then shows an honest "No course yet" state. A `has_published_course` field would fix this.
3. **Wrong practice answers do not reveal the correct answer** (the API returns only `result`, `explanation` and XP), so the UI shows the
   explanation, rules out the wrong option on retry and offers Try Again.
4. **Speaking cannot be scored**: no backend endpoint evaluates a spoken phrase, so the drill is practice only. Recognition quality
   depends on the browser (Chromium-based browsers work; others get the honest self-check).
5. **Media references are opaque.** The backend serves no images or audio; they render only when the reference is a URL. Words and
   sentences are read aloud with the device voice when no audio file exists. The 4 media questions stay unpublished.
6. **Admin forms**: add section, add unit and add/list words exist (all created as drafts). Courses, sentences and question create/edit forms are still not built (the endpoints exist).
7. **Practice reminders** are stored as a preference only. Conversation-partner sessions are limited to 5/hour and 20/day per instance.
8. A signed-out visit logs one expected `401` for the `GET /auth/me` probe in the browser console.

## Speaking page (3D)
`/app/speaking` renders a procedural 3D restaurant (see DESIGN.md). It reuses `features/speaking/liveSession.ts` (one-use token, microphone, audio
streaming) unchanged apart from a read-only `micStream` getter for the waveform. `npm run e2e:speaking` runs one real Gemini Live session
through it against the local scratch backend started with `--gemini`.
