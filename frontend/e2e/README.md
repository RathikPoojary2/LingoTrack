# Browser checks (Playwright)

Real-browser checks, kept outside the unit tests because they need Microsoft Edge or Chrome and, for the signed-in run, a
local scratch database. **They never use Neon**: the launcher refuses any database that is not on localhost.

| Script | What it proves | Needs |
| --- | --- | --- |
| `npm run e2e:public` | Landing page at 3 widths, real mouse drag in the sample lesson (no backend writes), language preview from `GET /languages`, adventure map, login page, route protection, reduced motion, axe scan | `npm run dev` on 5173 and a backend on 8000 (only `GET /languages` is used) |
| `npm run e2e:signed-in` | Onboarding, the 10-unit three-region map, locked units by URL and API, a lesson with the speaking drill (recognition stubbed), practice with ruled-out options, matching by tap and by drag, failed then passed challenge, region unlock, dashboard and HUD numbers, Hindi screens, settings, session expiry, mobile, admin, axe scans. `api-solver.mjs` completes units through the real API to reach later regions quickly | scratch backend + Vite on 5174 (below) |
| `npm run e2e:world` | The 3D dashboard world: WebGL canvas draws, one portal per server unit, hover cursor and mesh raycast click select, second click enters an open unit, locked never navigates; SVG fallback with WebGL disabled; reduced motion; mobile; 3D showcases; admin add section/word forms. (`e2e:signed-in` runs with WebGL disabled so software rendering does not slow it.) Run after `e2e:signed-in` (needs its progressed learner and admin) | same scratch rig |
| `node e2e/languages.mjs` | Every learning language: picks it, checks the course, meanings in the interface language, the browser map, and completes the WHOLE course through the real API (each pass unlocks only the next unit). Run `export_answers.py` first (it now exports every course) | scratch rig |
| `npm run e2e:speaking` | One short live Gemini session through the real browser client with a fake microphone | scratch backend with a Gemini key + Vite on 5175 (below) |

## Local scratch rig for the signed-in checks

1. Create an empty local PostgreSQL (any 14+): for example `initdb -D pgfe -U postgres --auth=trust`, start it on port
   54330 and `createdb -h 127.0.0.1 -p 54330 -U postgres lingotrack_e2e`. Override with `E2E_DATABASE_URL`.
2. From `backend/` (with the project virtualenv): `python ../frontend/e2e/backend_local.py --prepare` (migrates and seeds),
   then `python ../frontend/e2e/backend_local.py` (serves on 8001). It replaces only the Google token verifier with a fake
   that accepts `learner-token`, `admin-token` and `newbie-token`.
3. `python ../frontend/e2e/export_answers.py ../frontend/e2e/answers.json` (lets the script solve the seeded questions).
4. From `frontend/`: `VITE_DEV_API_TARGET=http://localhost:8001 npx vite --port 5174 --strictPort`, then
   `npm run e2e:signed-in`. The script truncates nothing itself: run `TRUNCATE users CASCADE` between runs for a fresh learner.
5. Speaking: `python ../frontend/e2e/backend_local.py --gemini` (port 8002; reads the Gemini key from `backend/.env` without
   printing it), Vite on 5175 with `VITE_DEV_API_TARGET=http://localhost:8002`, then `npm run e2e:speaking`. This uses one
   real Gemini session.

Screenshots are written to `e2e/out/` (git-ignored). Set `E2E_CHANNEL=chrome` to use Chrome, `PSQL` for the psql path.

Note: `backend_local.py` reads `E2E_BACKEND_PORT` (default 8001, 8002 with `--gemini`); use another port if 8001 is taken. `node e2e/shot-admin.mjs [paths]` screenshots the Admin Portal (set `PSQL` and `E2E_BASE`).
