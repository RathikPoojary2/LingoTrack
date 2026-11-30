# Feature 09 — Dynamic UI Translation (backend)

Status: **decisions D1-D12 approved as drafted; backend implemented and tested. Migration 0007 is applied to Neon (revision 0007) and the endpoint passed a live smoke test (32 of 32 checks) with the real Google Cloud Translation API and a real Google sign-in. Feature 10 is not started.** (Section 14.3-14.4 below were written before the key existed; the "Live verification" record at the end supersedes the parts that say the Google call is unverified.) Sections 1-13 are the approved proposal; section 14 records what was built.
Traces to: `mvp.md` §7 (Dynamic UI Translation), §6 (interface vs learning language), §23 (caching, fallback, rate limiting, external-API outage handling), §21 (`translation_cache`), §22 (`POST /translations`); `CLAUDE.md` rules ("Core features must work without Gemini or GCP Translation", "UI translation is cached", "Never expose API keys to React"); roadmap Day 3 "`POST /translations` with `translation_cache` and fallback on failure; test: translation failure falls back".

## 1. Scope, from the documents
The agreed order after Practice is Translation, Achievements, Admin. §7 says: Google Cloud Translation translates the **application interface** for the learner's chosen interface language; FastAPI checks cached translations, calls Google only on a miss, caches the result, and React displays it. Requirements: cache repeated translations, never send every label on every render, fall back if translation fails, keep learning-language content separate from interface translation, never turn a taught German word into another German word by accident.

Feature 09 = **the backend side of that flow**: a closed catalog of UI strings, a cache table, a provider adapter, fallback, rate limiting, and one endpoint. The React translation provider/cache (roadmap Day 4) is a frontend feature and is not part of this.

**Out of scope:** translating learning content (words, sentences, questions, hints, explanations, vocabulary meanings), the "controlled translation process" for word meanings (§7 last paragraph; it needs human review and admin tooling, see D1), translating arbitrary user-supplied text, Gemini, admin translation editing.

## 2. What it builds on
| Existing piece | Reused for |
| --- | --- |
| `languages` table (`is_interface_language`, `is_active`; seeded interface languages: **en, hi, kn, ta, te**) | the set of valid target languages (4 non-English targets) |
| `get_current_user` (session cookie, disabled-account check) | authentication |
| `meanings.FALLBACK_LANGUAGE = "en"` | the fallback language, same concept as vocabulary-meaning fallback |
| `requests` (already pinned for `google-auth`) | the provider call, if D3 chooses the REST API; no new dependency |
| `core.config.Settings` (env-based secrets) | the translation credential, never in code or responses |
| `core.errors` handlers, Pydantic `extra="forbid"` pattern, `find_leaks`/fixtures | validation and tests |

Nothing in Features 01-08 changes. There is no translation, rate-limiting or cache code today.

## 3. Findings that shape the design
1. **No arbitrary text.** `POST /translations` as sketched in §22 could be read as "send me strings to translate". That would let any signed-in user spend the Google quota with any text and would risk translating learning content. The proposal is a **server-owned, closed catalog** of UI strings (key, English source text). Clients ask for keys, never send text. The worst-case spend is then bounded by the catalog size times 4 languages, once each, forever (the cache is permanent), which is also why no daily budget table is proposed.
2. **Onboarding needs it before onboarding is complete.** The learner picks the interface language in onboarding step 1, and steps 2-4 should already appear in it (§6), but `user_learning_settings` does not exist until `POST /onboarding`. So the endpoint requires **sign-in but not onboarding**, and takes the target language explicitly (it does not read the stored setting).
3. **No credentials exist.** `.env` has the Google OAuth *sign-in* client ID only; there is no Cloud Translation key or service account. Until you provide one the provider is disabled and the endpoint serves cache plus English fallback (this is also the required outage behavior).
4. **Learning content is already separate.** Word meanings live in `vocabulary_translations` (English only, with `is_fallback`); question text carries `text_language_code`. A closed catalog guarantees the translator never sees German course content.
5. **Provider output cannot be trusted blindly:** placeholders (such as `{xp}`) can be mangled, strings can come back empty. Output is validated before it is cached.
6. **Serverless database, stateless app:** an in-memory cache would be lost on restart and not shared, so the cache is a table (§21 lists `translation_cache` "if stored in PostgreSQL").

## 4. User flows
1. Learner signs in, picks Kannada in onboarding. React calls `POST /translations {language: "kn"}` once and stores the result locally (keyed by `version`).
2. Server: validates the language, reads cached rows for the catalog strings, translates only the missing ones in one provider batch, validates and caches them, returns everything.
3. Provider unavailable or not configured: the missing keys come back in English, flagged in `fallback_keys`; status is `partial` or `fallback`; HTTP is still 200 and nothing is cached for those keys, so the next request retries (after a short back-off).
4. Interface language `en`: the English source is returned, no provider call.
5. Later (React): on `version` change or language change, call again; never per render.

## 5. API contract
`POST /translations` — signed-in user (401 without a session, 403 disabled account); **onboarding not required**.
```json
// request (extra fields rejected)
{ "language": "kn", "keys": ["nav.dashboard", "nav.learn"] }   // keys optional: omit = the whole catalog (max 200 keys)

// 200 response
{
  "language": "kn",
  "source_language": "en",
  "version": "a1b2c3d4e5f6",                 // hash of the catalog's source texts; changes when English text changes
  "status": "complete",                      // complete | partial | fallback
  "translations": { "nav.dashboard": "ಡ್ಯಾಶ್‌ಬೋರ್ಡ್", "nav.learn": "ಕಲಿಯಿರಿ" },   // every requested key is present
  "fallback_keys": []                        // keys returned in English because no translation was available
}
```
- `language`: lowercase code of an **active interface language** (`hi, kn, ta, te`; `en` allowed and returns the source). Anything else: 422.
- `keys`: each must be in the catalog (422 listing unknown keys, without echoing hidden data), no duplicates, at most 200.
- `status`: `complete` (no fallback), `partial` (some), `fallback` (all English).
- 429 `Too many translation requests` with `Retry-After` when the per-user limit is exceeded (D6).
- Provider problems never produce a 5xx; they produce `partial`/`fallback`.
- Translations are plain text; the client must render them as text, not HTML.

No `GET` form: the call may write the cache, so it is a POST (same reasoning as the idempotent-write endpoints elsewhere). No endpoint to list or edit the catalog in this feature.

## 6. The catalog (D8)
Lives in code (`app/services/ui_strings.py`) as `key -> English text`, with a marker for strings that must not be translated (for example the product name `LingoTrack`) and the placeholders each string allows. Initial content, taken only from strings the MVP names:

| Source | Keys (English text) |
| --- | --- |
| §9 sidebar | `nav.dashboard` Dashboard, `nav.learn` Learn, `nav.practice` Practice, `nav.revision` Revision, `nav.vocabulary` Vocabulary, `nav.settings` Settings, `nav.logout` Logout |
| §7 list | `action.continue_learning` Continue Learning, `action.check_answer` Check Answer, `feedback.correct` Correct, `action.try_again` Try Again, `action.complete` Complete, `unit.complete` Unit Complete |
| §6 onboarding | `onboarding.start_learning` Start Learning, `action.continue` Continue |
| §13 feedback | `feedback.excellent` Excellent!, `feedback.almost` Almost! Let's try again. |
| §16-17 | `action.start_revision` Start Revision, `status.mastered` Mastered, `status.learning` Learning, `status.needs_review` Needs Review |

About 22 short strings. The catalog is extended by the frontend features that need more (each addition is a one-line, reviewed change; the cache keys on the text hash, so nothing is invalidated by accident). Strings with learning-language content, names, numbers or user data are not allowed in the catalog; a test enforces that no catalog text equals any vocabulary word, sentence or question text.

## 7. Cache, provider, fallback
- **Table** `translation_cache` (migration 0007, additive): `language_code` (FK `languages.code`, not `en`), `source_hash` (SHA-256 of the English text), `source_text`, `translated_text`, `origin` (`machine` | `manual`, default `machine`; a future admin review can set `manual`, which is never overwritten), `created_at`; primary key `(language_code, source_hash)`. Rows are written with insert-if-absent, so two simultaneous first requests cannot create duplicates (they may both call the provider once; accepted, the cost is a few short strings).
- **Provider adapter** (`services/translation_provider.py`): Google Cloud Translation, server-side only, English source, a single batched call for all missing strings of one language (chunked to the provider's per-request limit), a short timeout (5 s), no retries inside the request, credential read from the environment (D3). The adapter sits behind an interface so tests use a fake provider and never contact Google.
- **Validation of provider output:** non-empty, placeholders identical to the source, length sanity bound; otherwise that key falls back to English and is not cached.
- **Back-off:** after a provider failure, the app does not call it again for 60 seconds (in-process), so an outage cannot be hammered by repeated requests.
- **Fallback:** English source text, per key, as above. Core features never depend on this endpoint.

## 8. Security and validation
- Auth required; disabled accounts refused; no user input reaches the provider (closed catalog) so there is no injection, prompt or cost-abuse path; the credential is read from the environment, never logged, never in a response, never exposed to React.
- Per-user rate limit and provider back-off (D6); response size is bounded by the catalog.
- Pydantic `extra="forbid"`, language regex plus database lookup, key allow-list, duplicate and count checks.
- Logs record language, counts and status only (no credential, cookie or token).
- Cache content is global, non-personal UI text; no learner data is stored in it.
- Translations may be wrong (machine output). Because they are UI chrome and not graded content, this is accepted, but the `origin` column lets a human override later. Native-speaker review of Hindi, Kannada, Tamil and Telugu is recommended before launch.

## 9. Database impact
One additive table, `translation_cache`, migration `0007` (previewed with `--sql`, verified on a throwaway local PostgreSQL, applied to Neon only after your explicit approval). No change to existing tables or data; no seed. Downgrade drops the table. Revision `0006` is the current Neon head.

## 10. Test plan
Mocked (SQLite, fake provider; Google is never called): auth (401, disabled 403, no onboarding needed); language validation (inactive, non-interface such as `de`, unknown, uppercase, `en` returns source with no provider call); key validation (unknown, duplicate, over 200, extra fields); cache hit makes no provider call; miss calls the provider once per request with only the missing strings and caches them; second request is served from cache; changed English text gets a new cache entry; provider down, timeout, bad response, missing credential: 200 with `partial`/`fallback`, English text, `fallback_keys`, nothing cached; back-off window respected; placeholder and empty-output validation; `manual` rows never overwritten; concurrent first requests leave one row; catalog separation test (no learning content); rate limit 429 with `Retry-After`; no secret or provider detail in any response or log; full-catalog response shape; `version` changes with the catalog.
Real PostgreSQL scratch cluster (not Neon): migration 0007 apply/downgrade, primary-key conflict behavior of the insert-if-absent, FK to `languages`.
**Cannot be verified without your input:** the real Google call (needs a credential and billing), and quality of the machine translations (needs native review).

## 11. Decisions I need from you
| # | Decision | My recommendation |
| --- | --- | --- |
| D1 | Scope = UI translation only; vocabulary-meaning translation (§7 "controlled process") is a later reviewed/admin step; Achievements stays Feature 10 | Yes |
| D2 | One endpoint `POST /translations {language, keys?}` over a **server-owned closed catalog** (clients never send text); signed-in, onboarding not required | Yes |
| D3 | Provider and credential: Cloud Translation Basic (v2) over REST with an API key restricted to the Translation API in `GOOGLE_TRANSLATE_API_KEY` (no new dependency), versus Advanced (v3) with a service account (adds `google-cloud-translate`). **What do you have/prefer, and is billing enabled?** | v2 with a restricted key, unless you already have a service account |
| D4 | Cache in a new `translation_cache` table (migration 0007) with an `origin` column | Yes |
| D5 | Failures never error: per-key English fallback, `status`, `fallback_keys`, not cached | Yes |
| D6 | Rate limiting: per-user 10 requests per minute (429 + `Retry-After`) and a 60-second provider back-off, both in-process (per instance; a shared limiter is a later hardening) | Yes |
| D7 | Validate provider output (placeholders, empty, length) before caching | Yes |
| D8 | The initial catalog above (about 22 strings), extended by later frontend features | Approve or edit the list |
| D9 | No hand-written Hindi/Kannada/Tamil/Telugu seed translations (I cannot vouch for them); machine output until a native speaker reviews it | Yes |
| D10 | Local development and tests run on a fake provider; a live Google test happens only after you provide a key and approve migration 0007, using a real sign-in | Yes |
| D11 | Include `version` (hash of the catalog) in the response so the client can cache locally | Yes |
| D12 | Valid targets are exactly the active interface languages in `languages` (currently hi, kn, ta, te, plus en as pass-through) | Yes |

## 12. Implementation plan (after approval)
1. Update this spec with your decisions.
2. Catalog module, provider interface plus Google adapter, fake provider, settings field, model `TranslationCache`, migration `0007` (preview and local PostgreSQL check; **not applied**).
3. Service (cache lookup, batch miss, validation, upsert, back-off, rate limiter), schemas, `api/translations.py`.
4. Tests (section 10) with a mutation check, then the full suite.
5. Report changed files and results, and stop. Applying 0007, adding a key and any live Google test wait for your explicit approval.

## 13. Project status carried forward (limitations and test gaps)
**State:** Neon is at revision `0006`. Features 01-08 are implemented. Features 05, 06, 07 and 08 passed live smoke tests against Neon with a real Google sign-in (Feature 08: 45 of 45 checks). The suite has 624 backend tests (mocked SQLite). There is no frontend and no hosting setup; "deployed" has meant Neon changes plus a local API run.

**Feature 07 (Mastery and Revision) limitations:** repeating a correct answer can reach `mastered` (retries are unlimited; mastery earns nothing); a wrong matching answer marks all of its words; no time decay, so a mastered word never becomes due again; days are UTC; example sentences and stored review schedules are not included; 10 of the 25 words cannot be revised until the 10 German drafts are reviewed and published. **Open item:** the 10 drafts are stored on Neon, unpublished and unreviewed, and their explanations still end with "Draft: unpublished until reviewed.", which must be removed before publishing; there is no admin API yet, so publishing would be a controlled database update needing your approval.

**Feature 08 (Practice) limitations:** the Grammar category is empty (no fill-in-the-blank practice questions); the pool is 12 questions (Vocabulary 9, Translation 3), so sets repeat quickly; categories are derived from the question type and are approximate; Speaking is a "coming soon" placeholder.

**Test and verification gaps that still stand:** the challenge pass/unlock flow and `/complete` were never run live on Neon (covered by mocked tests and an earlier local-PostgreSQL run only); concurrency was never tested through the Neon pooler (only on a local PostgreSQL via direct service calls); only one account has been used; the admin path does not exist; SQLite tests cannot verify PostgreSQL-specific behavior; real Google quota/billing is untested; daily XP can no longer be earned once all content is finished, which affects the daily goal.


---

# 14. Implementation record (Feature 09, built locally)

## 14.1 What was built, as approved
- `POST /translations` with `{language, keys?}` (extra fields rejected). Signed-in users only (401 without a session, 403 for disabled accounts); **onboarding is not required**. `language` must be a lowercase code of an active interface language (`hi, kn, ta, te`, plus `en`); anything else, including learning-only languages such as `de`, is 422. `keys` must be unique catalog keys (max 200, unknown keys 422). Response: `{language, source_language: "en", version, status: complete|partial|fallback, translations, fallback_keys}`; every requested key is present.
- **Closed catalog** `app/services/ui_strings.py`: 21 strings from mvp §6, §7, §9, §13, §16 and §17 (the spec estimated about 22). Clients never send text. Strings can be flagged `translate=False` (returned as written, never sent) and may carry `{placeholders}` that must survive translation. `version` is a hash of the catalog.
- **Cache** `translation_cache` (migration `0007`): primary key `(language_code, source_hash)`, `source_text`, `translated_text`, `origin` (`machine`|`manual`), `created_at`; CHECKs (`origin` valid, language not `en`), FK to `languages` with CASCADE. Written with insert-if-absent (`ON CONFLICT DO NOTHING`), and the response re-reads the stored row, so a concurrent or human-reviewed (`manual`) row always wins over machine output.
- **Provider** `app/services/translation_provider.py`: an interface plus `GoogleTranslateV2Provider` (Cloud Translation Basic v2 over REST with `requests`; key in an `X-Goog-Api-Key` header, not the URL; `format: text`; 100 strings per call; 5 s timeout; one call per request for all missing strings). Every failure becomes `ProviderUnavailable` with the original exception dropped, so no URL or header can leak. `get_translation_provider` returns `None` when `GOOGLE_TRANSLATE_API_KEY` is not set (new optional setting, `SecretStr`, documented in `.env.example`).
- **Fallback:** provider missing, down, slow, wrong count, empty, multi-line or placeholder-altering output all give English text for the affected keys, `status` partial/fallback, `fallback_keys`, HTTP 200, nothing cached for those keys. Cache hits are always served.
- **Rate limiting (D6):** 10 requests per user per 60 s (429 `Too many translation requests` with `Retry-After`), counted for every call including cache hits and `en`; a 60 s provider back-off after any provider exception. Both are in-process (per instance).
- **Output validation (D7):** non-empty, no control characters or newlines, length at most 4x the source plus 50, identical placeholders.
- **English** (`en`) returns the source with no provider call. Learning content is unreachable: the provider only ever receives catalog text, and a test asserts no catalog string equals any seeded word, meaning, sentence, prompt, hint, option or explanation.

## 14.2 Tests
`tests/test_translations.py` (80 tests, mocked SQLite, fake provider, `requests` mocked, Google never contacted): access and onboarding, language and key validation, English pass-through, cache hit/miss/partial/shared, only-missing strings sent, changed text, every fallback mode, no credential, back-off, rejected-string retry, placeholder and non-translatable handling, manual rows never overwritten, duplicate first insert, rate limit, catalog separation, no secrets in responses or settings repr, provider factory, adapter (header-not-URL, chunking, every failure mapped without leaking), constraints, and migration 0007 SQL, downgrade and name parity. Six mutation checks (no validation, no back-off, ignoring the cache, no rate limit, no language check, overwrite on conflict) each fail the intended tests.
Real PostgreSQL 16.9 (throwaway local cluster, not Neon): 0001 to 0007 apply, `alembic check` clean, constraints and FK behave, 8 simultaneous first requests give no errors and exactly one row per distinct string, a manual row is returned as stored, outage serves the cache or English, downgrade then upgrade round trip.

## 14.3 Not done and not verifiable yet
- **The real Google call has never been made:** no Translation key exists, `GOOGLE_TRANSLATE_API_KEY` is unset, and billing is unconfirmed. The adapter is verified only against a mocked `requests`. Unverified assumptions about Google: that the Basic v2 endpoint accepts the key in the `X-Goog-Api-Key` header, the 100-string chunk is within the real limit, and the response shape is `data.translations[].translatedText`.
- **Translation quality** (Hindi, Kannada, Tamil, Telugu) is unreviewed machine output; native review is recommended and the `manual` origin supports it later.
- Rate limit and back-off are per process; a shared limiter is a later hardening.
- Two simultaneous first requests may each call the provider once (a few short strings); the cache stays consistent.
- No admin editing of translations, no vocabulary-meaning translation, no frontend provider.

## 14.4 Deployment gate for Feature 09
Neon is at revision `0006`. Applying `0007` and, later, adding the key and a live Google test each need your explicit approval. The endpoint works without the key (English fallback), but the repository now contains a model for a table that does not exist on Neon yet; only `POST /translations` touches it, and it would return 503 until `0007` is applied.

## 14.5 Live verification (supersedes the "unverified" parts of 14.3 and 14.4)
- **Migration 0007 applied to Neon** (endpoint `ep-dry-cherry-b345fr0d-pooler`, database `neondb`) after re-confirming the target; revision `0006` to `0007`; `alembic check` clean; no other table changed.
- **Real Google call verified:** the Basic v2 endpoint accepts the key in the `X-Goog-Api-Key` header, the response shape is `data.translations[].translatedText`, and a batch of the 21 catalog strings is accepted. Output for hi, kn, ta and te was non-empty, differed from English and was written in the correct script. The earlier assumption about the 100-string chunk limit is still only an assumption (a batch of 21 per language was used).
- **Live smoke test, 32 of 32 checks** with a real Google sign-in: no-key API returns `fallback` (English, nothing cached); the key-enabled API returns `complete` for all four languages; the cache then holds exactly 21 rows per language (84 in total, all `machine`), each equal to an independently computed SHA-256 lookup; a key-less API serves identical results from the cache alone; `de`, unknown and uppercase languages, unknown keys and client-supplied text are rejected with 422; no seeded German content is in the catalog or cache; `/dashboard`, `/revision`, `/practice`, `/vocabulary`, `/progress` and `/onboarding` still return 200 on the new schema; the rate limit returns 429 with `Retry-After`; neither the API key nor the session cookie appears in any response or API log.
- **Still open:** quality of the machine translations is unreviewed (native review of Hindi, Kannada, Tamil and Telugu recommended; the `manual` origin allows overrides later); the rate limit and back-off are per instance; the endpoint was exercised only with one already-onboarded account (the "onboarding not required" rule is covered by mocked tests only); no hosting exists, so "deployed" means Neon at 0007 plus a local API run; the earlier gaps (challenge flow on Neon, pooler concurrency, second account, admin path) remain.
