# LingoTrack History Adventure — Complete End-to-End Implementation

You are continuing an existing LingoTrack application. Your task is to finish the entire History Adventure feature in **one continuous implementation workflow**, from the current backend implementation through the frontend, source preparation, integration, testing, and final verification.

Do not stop after the backend tests, migration preview, or planning phase. Continue through every phase that can safely be completed with the available credentials and environment. Do not ask me to approve every small step. Make reasonable engineering decisions, preserve existing behavior, and report only genuine blockers requiring my intervention.

## 1. Non-negotiable rules

- Inspect the existing repository before changing anything.
- Preserve the current folder structure, authentication, API contracts, existing learner features, admin authorization, and database conventions.
- Do not rewrite working backend features unnecessarily.
- Do not fabricate test results, source material, citations, generated episodes, audio, or integration success.
- Do not print, expose, or commit API keys, credentials, or secrets.
- Do not run destructive SQL, reset the database, drop tables, overwrite learner data, or remove existing content.
- Do not silently apply migrations or execute database writes against Neon. Prepare and validate the migration first. If Neon migration approval or credentials are unavailable, continue with all independent work and provide the exact remaining command and required approval.
- Do not run modified seeds or ingestion/publishing commands against Neon without explicit authorization.
- Do not use 21st.dev. Use the installed UI/UX Pro Max skill if available.
- Do not stop for cosmetic preferences. Choose a polished, cohesive fantasy-adventure design consistent with the existing LingoTrack product.

## 2. Phase A — Audit and verify the current implementation

Inspect the history implementation, including:
- `history_retrieval.py`
- `history_ingest.py`
- `history_agents.py`
- `history_validation.py`
- `cli_history.py`
- `0009_language_history.py`
- Existing history schemas, API routers, tests, frontend routing, styles, and shared components.

Run the complete backend test suite. The previous report showed 1,069 passing tests and two failures before fixes, followed by 64 passing targeted tests. These are historical results, not proof of the current state.

Verify the two previously failing guardrails:
1. Request bodies reject unknown fields.
2. Required settings are documented in `.env.example`.

Fix relevant regressions and rerun the full suite. Report exact results. Do not change unrelated tests just to make them pass.

Review migration 0009 and generate its SQL preview. Check foreign keys, constraints, vector dimensions, indexes, extension requirements, database compatibility, and downgrade safety.

Verify that retrieval always filters by the authenticated learner's language and approved sources. Verify progress isolation, admin authorization, idempotent ingestion, fact-check retries, and the rule that failed validation cannot publish an episode.

## 3. Phase B — Prepare trustworthy German source material

Create the German historical source corpus in the exact JSON format expected by `SourceIn` in `cli_history.py`.

Requirements:
- Use reputable, verifiable historical institutions, archives, museums, universities, or primary-source collections.
- Store source URLs, excerpts, titles, language metadata, and other required fields exactly as the schema expects.
- Verify that each source exists and that each excerpt actually supports the associated historical claims.
- Never invent URLs, quotations, citations, or facts.
- Include enough well-documented material for at least one complete beginner-friendly German history episode.
- Clearly distinguish established facts, disputed interpretations, and historical reconstruction.
- Ensure the German text is appropriate for the configured learner level.
- Keep the source records in draft until reviewed through the intended approval workflow.

If web access is available, verify the sources. If source verification is unavailable, produce a clearly labelled draft corpus and report the outstanding checks rather than pretending it is verified.

## 4. Phase C — Verify Gemini configuration

Inspect the project's installed Gemini SDK and current configuration.

Verify:
- `GEMINI_API_KEY`
- `GEMINI_TEXT_MODEL`
- `GEMINI_EMBEDDING_MODEL`

Check the supported model IDs and embedding dimensions against the actual SDK/API configuration. Do not expose secret values.

If valid credentials exist and API usage is authorized, run the smallest meaningful integration check and record the real result. If credentials are missing, complete everything else and provide the exact environment variable names and setup instructions. Do not substitute fake model output for a real integration test.

## 5. Phase D — Complete the backend

Finish any missing backend implementation required by the existing design.

The feature must support:
- Language-isolated historical retrieval.
- Approved-source-only retrieval for episode generation.
- Research, script generation, fact-checking, visual direction, and composition.
- Bounded fact-check retries.
- Deterministic validation of citations, names, numbers, quotations, language boundaries, and reconstruction labels.
- Learner episode listing and detail endpoints.
- Authenticated progress updates.
- Admin source management, retrieval previews, episode review, publish/unpublish/reject actions, and generation-run inspection.
- Idempotent ingestion and safe retry behavior.
- Appropriate validation, pagination, error handling, and logging without leaking secrets.

Make sure all API responses and request models are consistent with the existing frontend conventions. Add or update tests for any code changes.

## 6. Phase E — Build the complete frontend

Implement the missing frontend, not just a mockup or static screenshot.

### Learner experience

Create a complete History Adventure experience with:
- A discoverable History Adventure entry point in the existing learner app.
- A visually rich, immersive full-screen episode player.
- A chapter or scene timeline.
- Animated scene transitions.
- Historical scene compositions using procedural Three.js / React Three Fiber geometry and layered visual elements.
- Readable subtitles synchronized with narration timing where supported.
- Play, pause, replay, and scene navigation where compatible with the existing episode format.
- Episode title, historical context, learning level, progress, and source references.
- Loading, empty, error, unavailable, and completion states.
- Persistent progress through the existing authenticated history endpoints.

Use procedural/layered visuals rather than requiring Blender, paid assets, or unprovided external 3D models.

### Narration and accessibility

Use browser `speechSynthesis` as the initial narration mechanism if no generated audio is available.

- Clearly identify narration as browser-generated speech.
- Handle voice availability, cancellation, playback errors, navigation, and component unmounting.
- Synchronize subtitles as accurately as the available browser API permits. Do not claim word-level timing if it is unavailable.
- Do not fabricate audio assets or claim to have generated narration.
- Add keyboard support, accessible controls, reduced-motion behavior, responsive layouts, and a usable fallback when WebGL is unsupported.

### Visual design

Use an original fantasy-history aesthetic consistent with LingoTrack:
- Immersive historical environments.
- Layered depth and restrained 3D effects.
- Elegant typography and clear reading hierarchy.
- Smooth transitions and meaningful animation.
- Responsive layouts for desktop, tablet, and mobile.
- Minimal repetitive card grids and unnecessary bordered boxes.
- A fallback design that remains attractive without WebGL.

Maintain performance by limiting scene complexity, disposing of Three.js resources appropriately, and lazy-loading the 3D player when practical.

## 7. Phase F — Complete the separate admin review experience

Implement the History administration pages within the existing admin authorization boundary.

Include:
- Source inventory and source detail/review.
- Draft, approved, and rejected source states.
- Retrieval preview with language filtering.
- Generated episode list and episode review.
- Fact-check issues and supporting citations.
- Publish, unpublish, and reject actions.
- Generation-run status and errors.
- Clear loading, empty, success, and failure states.

Use the existing admin APIs and actual backend data. Do not invent counts, histories, or published episodes. Enforce `require_admin` server-side; hiding UI controls is not authorization.

Ensure reviewers can understand why an episode passed or failed validation and can inspect the evidence behind its historical claims.

## 8. Phase G — Database and integration safety

Prepare migration 0009 and validate it using the project's actual tooling.

If a local PostgreSQL test database is available, exercise the migration and pgvector behavior there. SQLite-only tests are not sufficient evidence that PostgreSQL vector retrieval works.

Do not:
- Apply migration 0009 to Neon without explicit approval.
- Run the production seed or modified ingestion scripts against Neon without explicit authorization.
- Publish generated episodes automatically.
- Assume that a migration preview means the migration was applied.
- Assume the vector extension is available without checking.

If a production database action requires my approval, complete all independent tasks first. Then provide a concise, explicit list of the remaining actions and their exact commands. Do not abandon the rest of the implementation while waiting.

## 9. Phase H — Full verification

Run all relevant checks available in the repository:

- Complete backend test suite.
- Frontend typecheck.
- Lint.
- Production build.
- Frontend unit tests.
- History API integration tests.
- Migration tests.
- Language-isolation tests.
- Admin authorization tests.
- Fact-check and failed-publication tests.
- Progress isolation tests.
- Frontend browser tests for the history listing, episode player, narration controls, progress, admin review, and error/empty states.
- Responsive checks and accessibility checks where tooling exists.
- PostgreSQL and pgvector integration tests if a suitable local test database is available.

Fix regressions and rerun the affected tests. Then rerun the complete relevant suites.

Do not claim a check passed unless it actually ran successfully. Clearly identify skipped tests and why they were skipped.

## 10. Execution strategy

Work in this order without unnecessary pauses:

1. Audit repository and environment.
2. Run the complete test suite.
3. Review the migration and prepare the SQL preview.
4. Prepare and verify the German source corpus.
5. Verify Gemini configuration and perform authorized integration checks.
6. Complete backend gaps.
7. Implement the learner frontend.
8. Implement the admin review frontend.
9. Add and run tests.
10. Fix regressions and perform final verification.
11. Produce a final implementation report.

Continue through all safe, independent work even if credentials or production approval are missing. Do not stop after producing a plan.

## 11. Final report

When finished, report:
- Files and features implemented.
- Backend and frontend test counts.
- Typecheck, lint, and production build results.
- Browser/accessibility test results.
- German source corpus location and verification status.
- Gemini configuration and integration status.
- Migration 0009 status: previewed, locally tested, or applied. Never conflate these states.
- Whether a real episode was generated, fact-checked, reviewed, and published.
- Any remaining manual action requiring credentials or explicit authorization.

The goal is a complete, tested, working History Adventure feature—not merely scaffolding, a design mockup, or a list of future tasks. Start now and continue until all safe implementation and verification work is complete.