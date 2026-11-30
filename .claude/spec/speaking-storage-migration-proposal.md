# Speaking Adventure: storage proposal (NOT applied, awaiting approval)

Status: **proposal only.** No migration file exists, nothing has been applied to Neon, and no data has been written. This follows rule 11 of `multi-agent.md`: audit first, present the migration, wait for approval.

## Why storage is needed at all

The audit found that the Speaking Adventure works without any new table for: the map, the four characters, 21 quests, Gemini Live sessions with a character voice and a quest mission, quest assessment from the transcript, and the review. Four parts of the spec cannot be delivered honestly without persistence, because today speaking sessions are deliberately never stored:

| Spec item | Why existing storage cannot do it |
| --- | --- |
| Speaking Journal (past sessions, reopen reviews, pagination) | No session or transcript is stored anywhere. |
| Map states: locked / in-progress / completed; quest progress | Needs per-learner quest results. |
| XP and "no duplicate award" | XP is computed only from `question_answers.xp_awarded` and `challenge_attempts.xp_awarded` (`services/dashboard.py::_xp`). There is no generic XP ledger. Speaking XP needs a source row, and an idempotency key so a repeated "session finished" request cannot pay twice. |
| Speaking achievements (First Conversation, Quest Master, 7-day speaking streak) | `achievements.metric` values are computed from stored learning data; nothing records speaking activity. |

The "Learning Orchestrator" named in the spec does not exist in this repository (the only agents are the History Adventure ones), so there is nothing to integrate with or reuse. The "next activity" recommendation is already done by the review endpoint from facts (`NextActivity`).

## Proposed migration `0011_speaking_sessions` (two tables, additive only)

```
speaking_sessions
  id                uuid        primary key
  user_id           uuid        not null  -> users.id            ON DELETE CASCADE
  completion_key    varchar(64) not null                          -- client-generated id for this session; makes "finish" idempotent
  language_code     varchar(10) not null  -> languages.code
  level             varchar(2)  not null  (CEFR check, as user_learning_settings)
  mode              varchar(10) not null  check in ('free','quest')
  scenario_id       varchar(30) not null
  character_id      varchar(40) null                              -- validated against services/speaking_characters.py, not a table
  quest_id          varchar(60) null                              -- validated against services/speaking_quests.py, not a table
  status            varchar(12) not null  check in ('completed','abandoned')
  started_at        timestamptz not null
  ended_at          timestamptz not null
  duration_seconds  integer     not null  check 0..3600
  learner_turns     integer     not null  check >= 0
  transcript        jsonb       null                              -- up to 60 turns of text; NEVER audio
  review            jsonb       null                              -- the FeedbackSummary, once generated
  quest_completed   boolean     null
  xp_awarded        integer     not null default 0
  created_at        timestamptz not null default now()
  unique (user_id, completion_key)                                -- idempotency: a repeated finish returns the same row
  index  (user_id, ended_at desc)                                 -- Journal listing and pagination

speaking_quest_progress
  user_id           uuid        not null -> users.id ON DELETE CASCADE
  quest_id          varchar(60) not null
  status            varchar(12) not null check in ('in_progress','completed')
  attempts          integer     not null default 1
  best_session_id   uuid        null -> speaking_sessions.id ON DELETE SET NULL
  completed_at      timestamptz null
  primary key (user_id, quest_id)
```

Static definitions (locations, quests, characters) stay in code, as they are today. No definition tables, so there is nothing to seed and no data write other than learners' own rows.

## How it would be used (backend, after approval)

* `POST /speaking/sessions/{completion_key}/complete`: authenticated, owner-only, idempotent (unique key). Stores the transcript and review, upserts quest progress, and awards XP **once**: only the first completed run of a quest earns its `reward.xp`; a free conversation earns a small capped amount per day. A repeat request returns the stored result with `xp_awarded` unchanged.
* `GET /speaking/sessions` (paginated, newest first) and `GET /speaking/sessions/{id}`: a learner can only read their own rows (404 for anyone else's).
* `DELETE /speaking/sessions/{id}`: a learner can delete their own transcript.
* `dashboard._xp` gains `speaking_sessions.xp_awarded` as a third source, so there is still **one** XP balance, not a competing one.
* New achievement metrics (`speaking_conversations`, `speaking_quests_completed`, `speaking_streak_days`) computed from these tables. Adding the achievement rows is a separate data step that needs its own approval.
* Corrections for Practice/Revision are read from the stored `review` of recent sessions; no new revision table.

## Privacy and retention (decisions needed)

A stored transcript is personal data. Proposed defaults, all for you to change: keep transcripts 90 days then null the `transcript` column (keeping duration, mode, quest result and XP); a "delete this session" button; never store raw audio; the transcript is the learner's own, never shown to anyone else, and never sent to a third party except the existing one-off review call to Gemini that already happens today.

## Rollout, if approved

1. Review the SQL first: `python -m alembic upgrade 0010:0011 --sql` (nothing runs against Neon).
2. Apply with your explicit "approved" for that migration only.
3. Then the backend endpoints, then the frontend Journal and map states switch from "not saved yet" to real data.

Rollback: the migration only adds two tables, so `downgrade` drops them; no existing table is altered.
