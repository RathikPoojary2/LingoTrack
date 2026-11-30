"""LingoTrack email templates: a small block model rendered to responsive HTML and to an equivalent plain-text part.

Each template builds a list of blocks from REAL data (the stored payload); the HTML and text renderers then draw the same
blocks, so the two parts can never disagree. Rules every email follows:
  * table layout and inline CSS only (no JavaScript, no web fonts, no external CSS); a <style> block adds a mobile
    breakpoint but every email already reads correctly without it;
  * every user-supplied value goes through html.escape; link targets come only from the validated APP_BASE_URL;
  * no tracking pixels, no click-tracking redirects, no secrets or session tokens in any link;
  * an image is decoration: every picture has alt text and sits on a solid background colour, so an email with images
    blocked still has the same layout, colours and message.
"""
import pathlib
import html
import re
from dataclasses import dataclass
from typing import Any, Callable

from app.core.config import Settings
from app.services.email_tokens import app_url

INK, VIOLET, VIOLET_DARK, CREAM, GOLD, MINT, CORAL, MIST = "#29264f", "#7560d9", "#5a46c4", "#fff6e7", "#ffe18a", "#73d6a1", "#ff927e", "#eae5ff"
MUTED = "#4a4678"
FONT = "'Nunito','Trebuchet MS',Verdana,Arial,sans-serif"
HEAD_FONT = "'Fredoka','Trebuchet MS',Verdana,Arial,sans-serif"


@dataclass(frozen=True)
class Rendered:
    subject: str
    preheader: str
    html: str
    text: str


# Block kinds: ("p", text) ("steps", [(title, text)]) ("stats", [(label, value)]) ("progress", label, percent, caption)
#              ("badge", name, description) ("button", label, url) ("note", text)
Block = tuple[Any, ...]


def esc(value: object) -> str:
    return html.escape(str(value), quote=True)


def one_line(value: str, limit: int = 200) -> str:
    """Header-safe text (subjects): control characters and line breaks removed."""
    return re.sub(r"[\x00-\x1f\x7f]+", " ", value).strip()[:limit]


def first_name(name: str | None) -> str:
    cleaned = one_line(name or "")
    return cleaned.split(" ")[0] if cleaned else "there"


@dataclass(frozen=True)
class Spec:
    subject: str
    preheader: str
    kicker: str
    title: str
    subtitle: str
    hero_bg: str
    blocks: list[Block]


# ---------------------------------------------------------------- content per template (real data only)
def _welcome(p: dict, s: Settings) -> Spec:
    who = first_name(p.get("recipient_name"))
    return Spec(
        subject=f"Welcome to LingoTrack, {who}!", preheader="Your language adventure starts with one small step.",
        kicker="Welcome aboard", title=f"Hi {who}, your adventure begins", subtitle="Lumo has been waiting for you.", hero_bg=VIOLET,
        blocks=[
            ("p", "You are in! LingoTrack turns learning a language into a quest: short lessons, friendly practice and rewards you can see growing."),
            ("steps", [
                ("Pick your languages", "Tell us the language you speak and the one you want to learn."),
                ("Start your first unit", "Words, phrases and sentences, a few minutes at a time."),
                ("Earn XP and build a streak", "Practise a little every day and watch your progress map fill up."),
            ]),
            ("button", "Start your adventure", app_url(s, "/app")),
            ("note", "Tip: five minutes a day beats an hour once a week."),
        ],
    )


def _achievement(p: dict, s: Settings) -> Spec:
    earned, total = int(p["earned_count"]), int(p["total_count"])
    return Spec(
        subject=f"Achievement unlocked: {one_line(p['name'], 80)}", preheader=one_line(p["description"], 110),
        kicker="Achievement unlocked", title=p["name"], subtitle="You earned a new badge.", hero_bg=VIOLET_DARK,
        blocks=[
            ("badge", p["name"], p["description"]),
            ("stats", [("Achievements earned", f"{earned} of {total}"), ("Total XP", f"{int(p['xp_total']):,}")]),
            ("progress", "Achievement collection", round(earned * 100 / total), f"{earned} of {total} badges collected"),
            ("button", "See all achievements", app_url(s, "/app/achievements")),
        ],
    )


def _course_completed(p: dict, s: Settings) -> Spec:
    return Spec(
        subject=f"You completed {one_line(p['course_title'], 90)}!", preheader=f"Every unit of {one_line(p['course_title'], 80)} is done.",
        kicker="Course complete", title=f"You finished {p['course_title']}", subtitle=f"{p['language_name']} · level {p['level']}", hero_bg=VIOLET_DARK,
        blocks=[
            ("p", f"Every unit in this course is complete. That is real, steady progress in {p['language_name']}, and it is all yours."),
            ("stats", [("Units completed", str(p["units_completed"])), ("Total XP", f"{int(p['xp_total']):,}")]),
            ("progress", "Course progress", 100, "100% complete"),
            ("button", "Choose your next challenge", app_url(s, "/app/learn")),
        ],
    )


def _streak(p: dict, s: Settings) -> Spec:
    days = int(p["days"])
    nxt = next((m for m in s.streak_milestones if m > days), None)
    blocks: list[Block] = [
        ("p", f"You have practised {days} days in a row. Small daily sessions are exactly how languages stick."),
        ("stats", [("Current streak", f"{days} days"), ("Total XP", f"{int(p['xp_total']):,}")]),
    ]
    if nxt:
        blocks.append(("progress", "Next streak milestone", round(days * 100 / nxt), f"{days} of {nxt} days"))
    blocks.append(("button", "Keep your streak going", app_url(s, "/app/practice")))
    return Spec(
        subject=f"{days}-day streak! Keep it going", preheader=f"{days} days in a row. Lumo is cheering for you.",
        kicker="Streak milestone", title=f"{days}-day streak", subtitle="Day after day, word after word.", hero_bg=VIOLET, blocks=blocks,
    )


def _inactive(p: dict, s: Settings) -> Spec:
    who = first_name(p.get("recipient_name"))
    n = int(p["days_inactive"])
    blocks: list[Block] = [
        ("p", f"It has been {n} day{'s' if n != 1 else ''} since you last practised {p['language_name']}. No pressure: a short session is enough to bring your words back."),
        ("stats", [("Total XP so far", f"{int(p['xp_total']):,}"), ("Longest streak", f"{int(p['longest_streak'])} days")]),
        ("button", "Practise for five minutes", app_url(s, "/app/learn")),
        ("note", "Your progress is saved exactly where you left it."),
    ]
    return Spec(
        subject=f"{who}, Lumo misses you", preheader=f"Your {one_line(p['language_name'], 40)} progress is waiting for you.",
        kicker="A friendly nudge", title=f"{who}, your words are waiting", subtitle="Pick up right where you stopped.", hero_bg=VIOLET, blocks=blocks,
    )


BUILDERS: dict[str, Callable[[dict, Settings], Spec]] = {
    "welcome": _welcome, "achievement_milestone": _achievement, "course_completed": _course_completed,
    "streak_milestone": _streak, "inactivity_reminder": _inactive,
}

# ---------------------------------------------------------------- HTML
def _html_block(block: Block) -> str:
    kind = block[0]
    if kind == "p":
        return f'<tr><td class="px" style="padding:0 32px 18px 32px;font:400 16px/1.6 {FONT};color:{INK};">{esc(block[1])}</td></tr>'
    if kind == "note":
        return f'<tr><td class="px" style="padding:0 32px 22px 32px;font:italic 400 14px/1.5 {FONT};color:{MUTED};">{esc(block[1])}</td></tr>'
    if kind == "steps":
        rows = "".join(
            f'<tr><td width="40" valign="top" style="padding:0 0 14px 0;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>'
            f'<td width="32" height="32" align="center" bgcolor="{GOLD}" style="border-radius:16px;font:700 15px/32px {FONT};color:{INK};">{i}</td></tr></table></td>'
            f'<td valign="top" style="padding:0 0 14px 0;font:400 15px/1.5 {FONT};color:{INK};"><strong style="font-weight:800;">{esc(t)}</strong><br>{esc(d)}</td></tr>'
            for i, (t, d) in enumerate(block[1], start=1)
        )
        return f'<tr><td class="px" style="padding:4px 32px 10px 32px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">{rows}</table></td></tr>'
    if kind == "stats":
        cells = "".join(
            f'<td class="stack" width="50%" valign="top" style="padding:4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
            f'bgcolor="{MIST}" style="border-radius:14px;"><tr><td align="center" style="padding:14px 8px;">'
            f'<div style="font:700 24px/1.2 {HEAD_FONT};color:{VIOLET_DARK};">{esc(v)}</div>'
            f'<div style="font:600 13px/1.4 {FONT};color:{MUTED};padding-top:2px;">{esc(l)}</div></td></tr></table></td>'
            for l, v in block[1]
        )
        return f'<tr><td class="px" style="padding:6px 28px 14px 28px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>{cells}</tr></table></td></tr>'
    if kind == "progress":
        pct = max(0, min(100, int(block[2])))
        fill = f'<td width="{pct}%" height="14" bgcolor="{MINT}" style="border-radius:7px;font-size:0;line-height:0;">&nbsp;</td>' if pct else ""
        rest = f'<td width="{100 - pct}%" style="font-size:0;line-height:0;">&nbsp;</td>' if pct < 100 else ""
        return (
            f'<tr><td class="px" style="padding:4px 32px 20px 32px;"><div style="font:700 14px/1.4 {FONT};color:{INK};padding-bottom:6px;">{esc(block[1])}</div>'
            f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{MIST}" style="border-radius:7px;"><tr>{fill}{rest}</tr></table>'
            f'<div style="font:400 13px/1.4 {FONT};color:{MUTED};padding-top:6px;">{esc(block[3])}</div></td></tr>'
        )
    if kind == "badge":
        return (
            f'<tr><td class="px" style="padding:0 32px 18px 32px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{GOLD}" '
            f'style="border-radius:16px;border:3px solid {INK};"><tr><td width="64" align="center" valign="middle" style="padding:14px 0 14px 14px;">'
            f'<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="48" height="48" align="center" bgcolor="{CORAL}" '
            f'style="border-radius:24px;border:3px solid {INK};font:700 22px/42px {FONT};color:{INK};" aria-hidden="true">&#9733;</td></tr></table></td>'
            f'<td valign="middle" style="padding:14px 16px;font:400 15px/1.5 {FONT};color:{INK};"><strong style="font:700 18px/1.3 {HEAD_FONT};">{esc(block[1])}</strong><br>{esc(block[2])}</td></tr></table></td></tr>'
        )
    if kind == "button":
        return (
            f'<tr><td class="px" align="center" style="padding:6px 32px 26px 32px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>'
            f'<td align="center" bgcolor="{VIOLET_DARK}" style="border-radius:14px;"><a href="{esc(block[2])}" target="_blank" '
            f'style="display:inline-block;padding:15px 30px;font:700 17px/1.2 {FONT};color:#ffffff;text-decoration:none;border-radius:14px;border:3px solid {INK};">{esc(block[1])}</a>'
            f'</td></tr></table></td></tr>'
        )
    raise ValueError(f"unknown email block {kind!r}")


def _footer_html(unsubscribe_url: str | None, preferences_url: str | None) -> str:
    if unsubscribe_url:
        why = (
            f"You are receiving this learning email because email updates are on for your LingoTrack account. "
            f'<a href="{esc(preferences_url)}" style="color:{VIOLET_DARK};">Email preferences</a> &nbsp;|&nbsp; '
            f'<a href="{esc(unsubscribe_url)}" style="color:{VIOLET_DARK};">Unsubscribe</a>'
        )
    else:
        why = "This is a one-time message about your LingoTrack account."
    return (
        f'<tr><td class="px" style="padding:20px 32px 28px 32px;border-top:2px solid {MIST};font:400 12px/1.6 {FONT};color:{MUTED};" align="center">'
        f'<strong style="color:{INK};">LingoTrack</strong> &middot; Learn languages through adventure<br>{why}</td></tr>'
    )


LUMO_CID = "lumo-mascot@lingotrack.app"  # id@domain form, which mail clients match most reliably
LUMO_PNG = pathlib.Path(__file__).parent / "assets" / "lumo.png"


def lumo_bytes() -> bytes:
    return LUMO_PNG.read_bytes()


def _render_html(
    spec: Spec, s: Settings, unsubscribe_url: str | None, preferences_url: str | None, sample: bool, inline_lumo: bool = False,
) -> str:
    lumo = f"cid:{LUMO_CID}" if inline_lumo else app_url(s, "/email/lumo.png")
    body = "".join(_html_block(b) for b in spec.blocks)
    banner = (
        f'<tr><td align="center" bgcolor="{GOLD}" style="padding:8px;font:700 12px/1.4 {FONT};color:{INK};">SAMPLE DATA: this is a preview, not a real email</td></tr>'
        if sample else ""
    )
    return f"""<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="x-apple-disable-message-reformatting">
<title>{esc(spec.subject)}</title>
<style>
@media only screen and (max-width:620px) {{
  .container {{ width:100% !important; }}
  .px {{ padding-left:20px !important; padding-right:20px !important; }}
  .stack {{ display:block !important; width:100% !important; }}
  .hero-title {{ font-size:26px !important; }}
  .lumo {{ width:96px !important; height:96px !important; }}
}}
</style>
</head>
<body style="margin:0;padding:0;background:{MIST};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:{MIST};font-size:1px;line-height:1px;">{esc(spec.preheader)}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{MIST}"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" class="container" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="{CREAM}" style="width:600px;max-width:600px;border-radius:20px;border:3px solid {INK};">
{banner}
<tr><td align="center" style="padding:20px 32px 0 32px;font:700 22px/1.2 {HEAD_FONT};color:{VIOLET_DARK};">LingoTrack</td></tr>
<tr><td class="px" style="padding:16px 20px 24px 20px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{spec.hero_bg}" style="border-radius:18px;border:3px solid {INK};">
<tr><td align="center" style="padding:26px 20px 8px 20px;">
<img class="lumo" src="{esc(lumo)}" width="120" height="120" alt="Lumo, the LingoTrack mascot, smiling" style="display:block;border:0;outline:none;width:120px;height:120px;border-radius:60px;background:{GOLD};color:{INK};font:700 14px/120px {FONT};text-align:center;">
</td></tr>
<tr><td align="center" style="padding:6px 24px 0 24px;font:800 12px/1.4 {FONT};letter-spacing:1.5px;text-transform:uppercase;color:{GOLD};">{esc(spec.kicker)}</td></tr>
<tr><td align="center" class="hero-title" style="padding:6px 24px 6px 24px;font:700 30px/1.2 {HEAD_FONT};color:#ffffff;">{esc(spec.title)}</td></tr>
<tr><td align="center" style="padding:0 24px 28px 24px;font:400 16px/1.5 {FONT};color:#f1edff;">{esc(spec.subtitle)}</td></tr>
</table></td></tr>
{body}
{_footer_html(unsubscribe_url, preferences_url)}
</table>
</td></tr></table>
</body>
</html>"""


# ---------------------------------------------------------------- plain text
def _text_block(block: Block) -> str:
    kind = block[0]
    if kind in ("p", "note"):
        return block[1]
    if kind == "steps":
        return "\n".join(f"{i}. {t}: {d}" for i, (t, d) in enumerate(block[1], start=1))
    if kind == "stats":
        return "\n".join(f"- {l}: {v}" for l, v in block[1])
    if kind == "progress":
        return f"{block[1]}: {block[3]} ({max(0, min(100, int(block[2])))}%)"
    if kind == "badge":
        return f"BADGE: {block[1]}\n{block[2]}"
    if kind == "button":
        return f"{block[1]}: {block[2]}"
    raise ValueError(f"unknown email block {kind!r}")


def _render_text(spec: Spec, unsubscribe_url: str | None, preferences_url: str | None, sample: bool) -> str:
    parts = ["SAMPLE DATA: this is a preview, not a real email"] if sample else []
    parts += [spec.kicker.upper(), spec.title, spec.subtitle, *(_text_block(b) for b in spec.blocks), "LingoTrack - Learn languages through adventure"]
    if unsubscribe_url:
        parts.append(f"You are receiving this learning email because email updates are on for your account.\nEmail preferences: {preferences_url}\nUnsubscribe: {unsubscribe_url}")
    else:
        parts.append("This is a one-time message about your LingoTrack account.")
    return "\n\n".join(parts) + "\n"


def render(
    template: str, payload: dict, settings: Settings, *, unsubscribe_url: str | None = None, sample: bool = False,
    inline_lumo: bool = False,
) -> Rendered:
    builder = BUILDERS.get(template)
    if builder is None:
        raise ValueError(f"unknown email template {template!r}")
    spec = builder(payload, settings)
    spec = Spec(**{**spec.__dict__, "subject": one_line(spec.subject, 150)})
    preferences_url = app_url(settings, "/app/settings") if unsubscribe_url else None
    return Rendered(
        subject=spec.subject, preheader=spec.preheader,
        html=_render_html(spec, settings, unsubscribe_url, preferences_url, sample, inline_lumo),
        text=_render_text(spec, unsubscribe_url, preferences_url, sample),
    )


# ---------------------------------------------------------------- clearly labelled sample data (previews and tests only)
SAMPLE_PAYLOADS: dict[str, dict] = {
    "welcome": {"recipient_name": "Sample Learner"},
    "achievement_milestone": {
        "name": "First Steps", "description": "Answer your first 10 practice questions correctly.", "icon": "star",
        "earned_count": 3, "total_count": 12, "xp_total": 240, "code": "sample", "recipient_name": "Sample Learner",
    },
    "course_completed": {
        "recipient_name": "Sample Learner", "course_title": "German for Beginners", "language_name": "German", "level": "A1",
        "units_completed": 10, "xp_total": 1850, "course_id": "00000000-0000-0000-0000-000000000000",
    },
    "streak_milestone": {"recipient_name": "Sample Learner", "days": 7, "streak_start": "2026-01-01", "xp_total": 520},
    "inactivity_reminder": {
        "recipient_name": "Sample Learner", "days_inactive": 4, "last_active_on": "2026-01-01", "xp_total": 520, "longest_streak": 7,
        "language_name": "German",
    },
}
