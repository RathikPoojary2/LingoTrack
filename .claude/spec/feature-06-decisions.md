I approve the five Feature 06 decisions:

1. Daily goal: default 20 XP per day.
2. Streak: count a day with at least one correct practice answer or a submitted challenge attempt, including failed attempts. Use actual persisted activity, not fabricated progress.
3. Day boundary: UTC for now.
4. Storage: add daily_goal_xp to user_learning_settings with a default of 20, using an additive migration 0005.
5. Path preview: show the next five units beginning with the current available or in-progress unit when applicable, preserving Feature 05 locking and content visibility rules.

Before implementation, update feature-06-spec.md to record these decisions and inspect the existing schema to confirm how daily XP, streaks, course progress, and the continue-learning unit can be calculated accurately. Distinguish XP earned today from activity today.

Implement only Feature 06, following the existing roadmap and project structure. Keep the dashboard endpoint read-only, do not fabricate data, and do not change Feature 01–05 business logic.

Preview migration 0005 and its SQL. Do not apply it to Neon or modify the live database without my explicit approval.

Run the relevant backend and frontend tests, report changed files and results, and identify any data that cannot yet be calculated reliably. Do not start Feature 07.