# LingoTrack — Replace History Adventure with a Production-Ready HTML Email Automation Agent

## Objective

Remove the proposed History Adventure feature from the current implementation plan. Do not build its learner frontend, Three.js history player, history narration, history admin pages, historical source corpus, or history-specific UI.

Instead, implement a complete Email Automation Agent in the existing LingoTrack application. The agent must automatically send event-triggered and scheduled emails to registered users.

Emails must be beautifully designed, responsive HTML experiences with LingoTrack branding, visual hierarchy, illustrations where appropriate, progress visuals, badges, and clear call-to-action buttons. Plain-text-only emails do not satisfy the requirement. Provide a plain-text alternative alongside HTML for accessibility and deliverability.

## Phase 1 — Inspect the existing repository

Inspect the existing FastAPI backend, React frontend, authentication, Google OAuth registration flow, user settings, progress and achievements models, scheduling/background-task conventions, configuration, database migrations, tests, and any existing email-related implementation.

Identify:
- The exact event that confirms a new account has been successfully created.
- The actual registered email and verified display name fields.
- Existing email providers or configuration.
- Existing progress, XP, streak, course-completion, and achievement events.
- Existing admin authorization and audit conventions.
- Existing migration head and database safeguards.

Do not assume that a user model, event, table, or email provider exists until you inspect the repository.

## Phase 2 — Implement the email automation engine

Implement an extensible event-driven email service with typed event payloads, validated recipients, template selection, delivery tracking, retry handling, and idempotency.

Support these events when the corresponding real application functionality exists:

1. `user.registered` — immediate welcome email.
2. `user.email_verification_required` — verification email only if the existing authentication design supports it.
3. `learning.milestone_reached` — achievement or level-up email.
4. `learning.course_completed` — course completion celebration.
5. `learning.streak_milestone_reached` — streak celebration.
6. `learning.inactive` — scheduled reminder when the user has not practised for a configurable period.
7. Relevant account-security or account-update events supported by the existing application.

Do not send emails for hypothetical events or features that are not implemented. Do not send a “welcome back” message immediately after first registration: use a genuine welcome email on registration and reserve “welcome back” for an appropriate return event if that behavior is deliberately implemented.

Email generation must not block the registration request. Use the repository's existing background job infrastructure if suitable. Otherwise introduce a small, reliable, retryable delivery mechanism that fits the current architecture. Do not add a distributed queue or microservice without a demonstrated need.

Prevent duplicate emails using stable event identifiers or idempotency keys. Handle retries, provider timeouts, permanent failures, and invalid recipients. Never mark an email delivered when the provider has not confirmed acceptance.

## Phase 3 — Build professional HTML email templates

Create a reusable template system using the project's established language and dependency conventions.

Create branded responsive HTML templates for:
- Welcome and getting started.
- Email verification, if applicable.
- Achievement and streak milestones.
- Course completion.
- Inactivity reminders.
- Account notifications where appropriate.

Design requirements:
- Original LingoTrack visual identity, consistent with its fantasy-adventure learning experience and Lumo mascot.
- Attractive hero section, appropriate illustrations, headings, meaningful content, CTA buttons, footer, and mobile-friendly spacing.
- Visually useful progress indicators, XP summaries, or badges only when supported by actual data.
- Inline CSS and email-client-compatible table layouts where appropriate.
- Accessible contrast, alt text, and readable typography.
- Graceful image-blocking behavior.
- Safe escaping of user-supplied values to prevent HTML injection.
- No JavaScript, Three.js, or interactive website components inside email HTML.
- Include a plain-text multipart alternative for each email.

Use absolute URLs from a validated application base URL. Never put secrets or internal tokens into tracking links. Verification tokens must be short-lived, single-use, and securely generated when the existing auth flow supports verification.

Preview every template locally using safe sample data, clearly labelled as sample data. Add tests for rendering, escaping, CTA URLs, missing optional fields, and mobile-oriented layout structure.

## Phase 4 — Select and integrate email delivery

First inspect whether a transactional email provider is already configured. Reuse it if appropriate.

If no provider exists, implement a provider abstraction and select a suitable provider such as Resend or Amazon SES based on the current stack and configuration. Do not claim a provider account exists.

Use environment variables for provider credentials, sender identity, application URL, and relevant settings. Document every setting in `.env.example`, with placeholders only. Never log API keys or complete verification tokens.

If provider credentials and a verified sender domain are available, run a minimal authorized integration test. Otherwise complete local rendering and mock-provider tests, and clearly list the remaining configuration steps.

Implement webhook signature verification if provider delivery events are used. Handle bounce and complaint events and suppress future nonessential sends to invalid or complaining recipients as appropriate.

## Phase 5 — User preferences and delivery safety

Implement or reuse notification preferences so users can manage nonessential learning reminders and achievement emails.

- Do not allow promotional or engagement preferences to disable legally or operationally necessary security messages.
- Respect unsubscribe requests and applicable email rules.
- Include an appropriate unsubscribe mechanism for nonessential messages.
- Avoid repeated or excessive reminders.
- Make inactivity thresholds and scheduling configurable.
- Do not send marketing emails without the necessary consent.
- Use the user's actual email and relevant real account data.
- Do not expose one user's information in another user's email.

Track status such as queued, accepted by provider, delivered when confirmed, failed, bounced, or suppressed, according to what the provider actually reports. Do not treat provider acceptance as proof of inbox delivery.

## Phase 6 — Admin visibility

Integrate a minimal email operations area into the existing admin portal if the current structure supports it.

Show real:
- Template names and active status.
- Delivery totals by status.
- Recent send attempts and errors.
- Event type, recipient identifier, and timestamps.
- Retry or resend actions protected against duplicate sends.
- Template preview using sample data.

Restrict access using existing server-side admin authorization. Redact tokens and sensitive content from logs. Never expose provider credentials or verification tokens in the admin interface.

## Phase 7 — Database and migration safety

Prefer existing tables and infrastructure where practical. If persistence is required for delivery attempts, idempotency, preferences, or scheduled reminders, design the smallest additive migration consistent with existing conventions.

Do not apply migrations to Neon, run modified seeds, or write production data without my explicit approval. Do not reset, drop, or overwrite existing tables or data.

Complete all work that can be safely performed locally, including migration creation, offline SQL review, local database tests if available, and mocked provider integration.

Clearly distinguish a migration that was authored, previewed, locally tested, and actually applied.

## Phase 8 — Frontend integration

If useful, add notification preferences to the existing learner settings page and add a separate email operations section to the admin portal.

Keep these interfaces consistent with LingoTrack's existing design system. Do not build a new learner dashboard or alter unrelated learning flows.

Provide real loading, success, error, and empty states. Do not display fabricated delivery statistics.

## Phase 9 — Testing and verification

Run:
- The complete existing backend test suite.
- All relevant frontend tests, typecheck, lint, and production build.
- Email template rendering and escaping tests.
- Registration-to-welcome-event tests.
- Idempotency and duplicate-event tests.
- Retry, timeout, and permanent-failure tests.
- Preference and unsubscribe tests.
- Admin authorization tests.
- Provider webhook signature tests if webhooks are implemented.
- Scheduling and inactivity threshold tests if scheduling is implemented.
- Local database and migration tests where available.

Use a mock provider by default. Never send real emails to users during tests. Only perform an actual email integration test when the provider is configured and the test recipient and action are explicitly authorized.

Fix regressions and rerun the relevant suites. Report exact results; do not claim unexecuted tests passed.

## Phase 10 — Final report

Provide:
1. What History Adventure work, if any, was removed or excluded.
2. Email agent architecture and files changed.
3. Event triggers and templates implemented.
4. A preview of each HTML email.
5. Provider and sender-domain configuration required.
6. Database migration status and any approval still required.
7. Full test, lint, typecheck, and build results.
8. What works end-to-end now.
9. Any remaining blocker requiring credentials or my explicit authorization.

Execute this as one continuous workflow. Do not stop after planning or backend implementation. Continue through frontend integration, template previews, tests, and verification until all safe work is complete. Do not change unrelated application logic or claim unverified functionality works.