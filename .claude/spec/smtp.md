# Task: Configure Gmail SMTP for LingoTrack Email Agent

Read `@.claude/spec/email-agent.md` and inspect the existing backend email implementation before making changes.

## 1. Add Gmail SMTP support

Implement a Gmail SMTP provider using the existing email provider abstraction.

Use these Gmail settings:
- SMTP host: `smtp.gmail.com`
- SMTP port: `587`
- Encryption: STARTTLS
- Authentication: Gmail address and Google App Password

Use the environment variable names already established by the project where possible. If new variables are required, document them consistently.

Expected configuration, subject to the project's existing naming conventions:

```dotenv
EMAIL_PROVIDER=disabled
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USERNAME=
SMTP_PASSWORD=
EMAIL_FROM=
APP_BASE_URL=http://localhost:5173
```

Do not put actual credentials into source code, tracked files, frontend environment variables, or logs.

## 2. Preserve all existing Email Agent behavior

Keep:
- Database outbox and idempotency
- Existing templates and welcome emails
- Achievement, course-completion, streak and inactivity events
- Retry handling and exponential backoff
- Per-user email caps
- User consent and email preferences
- Unsubscribe links and one-click unsubscribe
- Bounce/complaint suppression where supported
- Admin email dashboard and delivery records
- Existing Resend adapter and webhook implementation

Do not automatically opt existing users into nonessential learning emails. Verify that existing consent defaults are safe.

SMTP acceptance must not be reported as confirmed inbox delivery. If SMTP cannot provide bounce or complaint events, represent delivery status honestly and document the limitation.

## 3. Secure configuration

- Use Python's standard email and SMTP libraries unless the project already has an appropriate dependency.
- Use STARTTLS with certificate verification.
- Handle authentication errors, timeouts, transient failures and permanent failures correctly.
- Never log credentials, app passwords or sensitive email contents.
- Update `.env.example` and the README with placeholders and setup instructions.
- Confirm that `backend/.env` is excluded from Git.
- Do not display secret values in terminal summaries or reports.

I will enter my Gmail address and App Password directly into my local `backend/.env`. Do not ask me to paste the password into chat.

## 4. Testing

Add tests using mocked SMTP connections. Test:
- Successful SMTP submission
- STARTTLS and authentication behavior
- Authentication failure and connection timeout
- Transient versus permanent SMTP failures
- Retry and idempotency behavior
- Consent, opt-out and unsubscribe behavior
- Regression compatibility with the existing Resend provider

Run the relevant tests and then the complete backend test suite. Report exact pass, fail and skipped counts.

Do not send any real email during testing.

## 5. Keep sending disabled

This is mandatory:
- `EMAIL_PROVIDER` must remain `disabled` by default.
- Do not switch it to SMTP automatically.
- Do not send a test email, welcome email or inactivity reminder.
- Do not run the live inactivity command.
- Do not activate Resend or register a live webhook as part of this task.
- Do not modify Neon data or apply database migrations without explicit approval.

You may run mocked tests and safe dry-run commands.

## 6. Final report

After implementation, report:
1. Files changed.
2. Exact environment variable names and which ones I must fill in locally.
3. Exact commands to run the relevant tests.
4. The actual test results.
5. Any limitations of Gmail SMTP regarding sending limits, delivery confirmation and bounce tracking.
6. The steps I must complete before authorizing one real test email to my own Gmail account.

Complete the safe implementation now. Do not stop after producing a plan.