# Feature 06 — Learner Dashboard API

Status: **decisions approved (`feature-06-decisions.md`); backend implemented; migration 0005 previewed but NOT applied to Neon.**
Traces to: `mvp.md` §8 (User Dashboard), §9 (sidebar), §18 (daily goal), §21 (`user_learning_settings` holds the daily goal); roadmap Day 3 first item, `GET /dashboard` "computed from stored data".

## 1. Scope
Roadmap Day 3 bundles about six features. Per the one-feature-at-a-time rule, Feature 06 is only the **read-only dashboard API**, built on data Feature 05 already stores. Anything that needs data that does not exist yet is left out of the response instead of being faked.

## 2. Approved decisions
1. **Daily goal:** default **20 XP per day**.
2. **Streak:** a day counts if the learner has at least one **correct practice answer** or at least one **submitted challenge attempt (including a failed one)**. Actual persisted activity only.
3. **Day boundary:** **UTC**.
4. **Storage:** new column `user_learning_settings.daily_goal_xp` (default 20) through additive migration **0005**. Read-only in this feature (changing it belongs to Settings, §18).
5. **Path preview:** the next **five** units beginning with the current available or in-progress unit, using the Feature 05 lock and visibility rules.

## 3. Schema inspection: what can be calculated, and from where
| Quantity | Source | Notes |
| --- | --- | --- |
| XP total | `SUM(question_answers.xp_awarded) + SUM(challenge_attempts.xp_awarded)` for the user | Practice XP is stored on the answer row; the +50 challenge XP is stored on the attempt. Challenge answer rows always have `xp_awarded = 0`, so nothing is double counted. Includes XP from units that are later unpublished (earned XP is not revoked). |
| **XP earned today** | same sums restricted to `created_at` / `submitted_at` in `[today 00:00 UTC, tomorrow 00:00 UTC)` | Measures *reward*. |
| **Activity today** | a correct practice answer (`submission_id IS NOT NULL AND is_correct`) **or** any challenge attempt with `submitted_at` today | Measures *engagement*. |
| Streak days | the set of UTC dates with qualifying activity (same two sources) | Daily timestamps are `timestamptz`; the date is taken in UTC explicitly (`timezone('UTC', col)::date` on PostgreSQL), never the session time zone. |
| Course progress | `unit_states` (the same function `GET /progress` and the locking rules use) | `units_completed` = status `completed` over the learner's published path in the learning language. |
| Continue-learning unit | first unit in path order whose status is `available` or `in_progress` | Same ordering and lock rules as Feature 05. Section progress = completed / total units of that unit's section within the visible path. |
| Daily goal target | `user_learning_settings.daily_goal_xp` | New column (0005). |

**XP earned today is not the same as activity today.** They differ in both directions:
- a repeated correct answer to an already-rewarded question, or a retake after the first pass, is activity but earns 0 XP (the streak continues, the goal does not advance);
- a failed challenge attempt is activity (streak) and earns 0 XP;
- a wrong practice answer is neither activity nor XP.
The response therefore reports both: `daily_goal.earned_today_xp` / `met` (XP) and `streak.active_today` (activity).

### Things that cannot be calculated reliably yet
- **Time zone:** days are UTC, so a learner far from UTC may see the day roll over mid-evening. A per-user time zone is not stored.
- **Daily XP once all content is finished:** XP is awarded once per question and once per unit, so a learner who has done everything can no longer meet the goal. Acceptable for the 3-unit slice; needs a product decision when content grows.
- **Study history before Feature 05:** none exists, streaks start from the first stored activity.
- **Revision reminder** (mvp §8E) and **achievements** (§8G): the mastery/revision and achievement data do not exist yet. The keys are omitted rather than returned as zeros.
- **Welcome greeting text** is UI translation (a later feature); the API returns only the name.
- **Overall percent** counts units, not weighted by size.

## 4. Out of scope
Revision, achievements, quick activities (static links), speaking, translation, admin, changing the goal, per-user time zones.

## 5. Endpoint
`GET /dashboard`: signed-in, onboarded learner (401 / 403 disabled / 403 `Onboarding required`). Never writes; no user ID is accepted; one learner can never see another's numbers.

```json
{
  "as_of_date": "YYYY-MM-DD",            // today in UTC, makes the day boundary explicit
  "welcome": {"name", "picture_url", "interface_language": {code,name,...}, "learning_language": {...}, "level"},
  "stats": {
    "xp_total": 0,
    "streak": {"current": 0, "longest": 0, "active_today": false, "last_active_date": null},
    "daily_goal": {"target_xp": 20, "earned_today_xp": 0, "met": false},
    "course_progress": {"units_completed": 0, "units_total": 3, "percent": 0}
  },
  "continue_learning": {"unit_id", "unit_title", "section_title", "status",
                         "section_units_completed", "section_units_total", "section_percent"},
  "path_preview": [{"unit_id", "title", "section_title", "status", "is_locked"}]
}
```
- `streak.current`: consecutive active days ending today, or ending yesterday when there is no activity yet today (the streak is not shown as broken before the learner has had the chance to study today). `0` otherwise. `longest` is the longest run ever. `last_active_date` is `null` with no activity.
- `continue_learning` is `null` when every published unit is completed or nothing is published; `path_preview` is then `[]`.
- `path_preview` has at most 5 items, starting at the continue-learning unit, in path order; statuses are `completed`, `in_progress`, `available` or `locked` exactly as in `GET /progress` (units after the current one that are already completed stay `completed`).
- `percent` values are rounded half up for display only (same helper as Feature 05).
- No answer keys, explanations, question IDs, other learners' data, or secrets appear anywhere.

## 6. Data model: migration 0005 (additive)
`ALTER TABLE user_learning_settings ADD COLUMN daily_goal_xp INTEGER NOT NULL DEFAULT 20` plus `CHECK (daily_goal_xp BETWEEN 10 AND 500)` named `ck_user_learning_settings_daily_goal_xp_valid`. Existing rows take the default; nothing else is touched. Downgrade drops the constraint and the column (no other table depends on it). No new index: the dashboard reads by `user_id`, covered by the existing unique/PK indexes on `question_answers` and `challenge_attempts`; the date aggregation runs over one learner's rows. Revisit with `(user_id, created_at)` / `(user_id, submitted_at)` indexes only if measurement shows a need.

## 7. Acceptance criteria and test plan
Mocked (SQLite, fake Google): 401/403 handling; read-only (row counts unchanged by calls); new learner shape (xp 0, streak 0/0, goal 20 not met, first unit continue, preview `available` then `locked`); XP total equals stored XP and does not change on replay; XP today excludes yesterday; **activity today vs XP today** cases (repeat correct answer, failed challenge, wrong answer); streak run / gap / yesterday-only / today-only / longest survives a reset / UTC-midnight boundary; goal `met` at exactly 20; course progress equals `GET /progress`; unpublished and other-language content ignored; preview length 5, starts at the current unit, locked statuses preserved; another learner's data excluded; recursive answer-leak scan; migration parity (model vs migration, head `0005`, SQL preview additive).
Real PostgreSQL (throwaway local cluster, **not Neon**): the UTC date SQL, migration 0005 apply/downgrade, constraint behavior.
Not testable here: Neon itself, the pooler, and real Google sign-in against the new endpoint until 0005 is applied and approved.
