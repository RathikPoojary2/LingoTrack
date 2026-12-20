"""Operator commands for the email agent. Run from backend/:

    python -m app.cli_email preview --out ./email_previews     # write every template with SAMPLE data to HTML/text files (no database, no sending)
    python -m app.cli_email run                                  # worker: send everything that is queued or due for retry
    python -m app.cli_email inactivity                           # dry run: who would get an inactivity reminder
    python -m app.cli_email inactivity --apply                   # queue those reminders (then `run` sends them)
    python -m app.cli_email send-test --to you@example.com --template welcome --yes-send-real-email

These two jobs can run by themselves inside the API process: set EMAIL_SCHEDULER=true on the deployed server (see
app/services/email_scheduler.py). Otherwise schedule `run` (every few minutes) and `inactivity --apply` (once a day) with cron /
Windows Task Scheduler / your host's scheduler. Nothing here sends to a real learner except `run`, which only delivers rows that application events already queued.
`send-test` sends ONE clearly labelled sample email to the address you give, and only with the explicit confirmation flag.
"""
import argparse
import sys
from pathlib import Path

from app.core.config import get_settings
from app.db.session import get_sessionmaker
from app.services import email_service, email_templates, email_triggers
from app.services.email_events import TEMPLATES
from app.services.email_provider import OutgoingEmail, PermanentEmailError, TemporaryEmailError, build_provider
from app.services.email_tokens import unsubscribe_page_url


def write_previews(out: Path) -> list[Path]:
    settings = get_settings()
    out.mkdir(parents=True, exist_ok=True)
    written = []
    for name, payload in email_templates.SAMPLE_PAYLOADS.items():
        import uuid

        unsubscribe = unsubscribe_page_url(uuid.UUID(int=0), settings) if TEMPLATES[name]["category"] != "transactional" else None
        rendered = email_templates.render(name, payload, settings, unsubscribe_url=unsubscribe, sample=True)
        for suffix, body in (("html", rendered.html), ("txt", rendered.text)):
            path = out / f"{name}.{suffix}"
            path.write_text(body, encoding="utf-8")
            written.append(path)
    return written


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="app.cli_email", description=__doc__.split("\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)
    preview = sub.add_parser("preview")
    preview.add_argument("--out", type=Path, default=Path("email_previews"))
    run = sub.add_parser("run")
    run.add_argument("--limit", type=int, default=100)
    inactivity = sub.add_parser("inactivity")
    inactivity.add_argument("--apply", action="store_true")
    test = sub.add_parser("send-test")
    test.add_argument("--to", required=True)
    test.add_argument("--template", required=True, choices=sorted(TEMPLATES))
    test.add_argument("--name", default=None, help="recipient first name shown in the greeting (welcome template only)")
    test.add_argument("--yes-send-real-email", action="store_true")
    args = parser.parse_args(argv)
    settings = get_settings()

    if args.command == "preview":
        for path in write_previews(args.out):
            print(path)
        print("Sample data only. Open the .html files in a browser.")
        return 0
    if args.command == "run":
        provider = build_provider(settings)
        if provider is None:
            print("Email is not configured (set EMAIL_PROVIDER to gmail_api, resend or smtp, with that provider's credentials); nothing to send.")
            return 0
        with get_sessionmaker()() as db:
            print(email_service.run_due(db, settings, provider, limit=args.limit))
        return 0
    if args.command == "inactivity":
        stats: dict = {}
        with get_sessionmaker()() as db:
            lines = email_triggers.schedule_inactivity_reminders(db, settings, apply=args.apply, stats=stats)
        print("\n".join(lines) or "no learner needs a reminder")
        print(
            f"summary: {stats['inactive']} inactive for {settings.email_inactivity_days}+ days "
            f"(up to {settings.email_inactivity_max_age_days}); {stats['no_consent']} skipped (switched off or unsubscribed from reminders); "
            f"{stats['too_soon']} skipped (reminded recently); {stats['qualifying']} {'queued' if args.apply else 'would be queued'}"
        )
        if not args.apply:
            print("dry run: nothing queued and no email sent (add --apply to queue; `run` then sends)")
        return 0
    if args.command == "send-test":
        provider = build_provider(settings)
        if provider is None:
            print("error: email is not configured (set EMAIL_PROVIDER to gmail_api, resend or smtp, with that provider's credentials)", file=sys.stderr)
            return 2
        if not args.yes_send_real_email:
            print("error: this sends a real email; add --yes-send-real-email to confirm", file=sys.stderr)
            return 2
        if settings.email_provider == "gmail_api":
            try:
                with get_sessionmaker()() as db:
                    if email_service.gmail_daily_used(db) >= settings.gmail_daily_limit:
                        print(f"error: Gmail daily sending limit reached ({settings.gmail_daily_limit}/day)", file=sys.stderr)
                        return 1
            except Exception:  # noqa: BLE001 - offline CLI usage without DB still sends controlled test email cleanly
                pass
        # The welcome email has no made-up numbers, so it is sent as the real thing; other templates stay labelled as samples.
        real = args.template == "welcome"
        payload = dict(email_templates.SAMPLE_PAYLOADS[args.template])
        if real:
            payload["recipient_name"] = args.name
        inline = settings.email_provider in ("smtp", "gmail_api")
        rendered = email_templates.render(args.template, payload, settings, sample=not real, inline_lumo=inline)
        try:
            result = provider.send(OutgoingEmail(
                to=args.to, subject=rendered.subject if real else f"[SAMPLE] {rendered.subject}", html=rendered.html, text=rendered.text,
                idempotency_key=f"lingotrack-test-{args.template}-{args.to}",
                inline_images={email_templates.LUMO_CID: email_templates.lumo_bytes()} if inline else {},
            ))
        except (TemporaryEmailError, PermanentEmailError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 1
        print(f"accepted by {result.provider} as {result.message_id} (acceptance is not proof of inbox delivery)")
        return 0
    return 2


if __name__ == "__main__":
    sys.exit(main())
