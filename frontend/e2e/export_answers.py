"""Reads the LOCAL scratch DB (port 54330) and writes a JSON solver table for the browser E2E. Never Neon."""
import json
import os
import sys
from urllib.parse import urlsplit

LOCAL = os.environ.get("E2E_DATABASE_URL", "postgresql://postgres@127.0.0.1:54330/lingotrack_e2e")
os.environ.update(DATABASE_URL=LOCAL, DATABASE_URL_DIRECT=LOCAL, JWT_SECRET="x" * 40, GOOGLE_CLIENT_ID="x")
sys.path.insert(0, os.getcwd())
from sqlalchemy import select  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.db.session import get_sessionmaker  # noqa: E402
from app.models.course import Course, Section, Unit  # noqa: E402
from app.models.question import Question  # noqa: E402

assert urlsplit(get_settings().database_url).hostname in ("127.0.0.1", "localhost"), "E2E must use a LOCAL scratch database, never Neon"
out = {}
with get_sessionmaker()() as db:
    units = {u.id: u for u in db.scalars(select(Unit))}
    course_of = {u.id: c for u, c in db.execute(select(Unit, Course.slug).join(Section, Section.id == Unit.section_id).join(Course, Course.id == Section.course_id)).all()}
    for q in db.scalars(select(Question).where(Question.is_published.is_(True))):
        opts = list(q.options)
        entry = {"type": q.type, "course": course_of[q.unit_id], "unit": units[q.unit_id].slug, "challenge": q.is_challenge, "prompt": q.prompt, "optset": "||".join(sorted(o.text for o in opts))}
        if q.type in ("multiple_choice", "image_selection", "listening"):
            entry["correct"] = [o.text for o in opts if o.is_correct][0]
            entry["all"] = [o.text for o in opts]
        elif q.type in ("drag_drop", "sentence_ordering", "fill_blank"):
            entry["order"] = [o.text for o in sorted((o for o in opts if o.correct_position is not None), key=lambda o: o.correct_position)]
        elif q.type == "matching":
            by = {}
            for o in opts:
                by.setdefault(o.match_key, {})[o.side] = o.text
            entry["pairs"] = [[v["left"], v["right"]] for v in by.values()]
        out[f"{q.id}"] = entry
    out["_units"] = [{"slug": u.slug, "sort": u.sort_order, "title": u.title} for u in sorted(units.values(), key=lambda u: u.sort_order)]
path = sys.argv[1]
open(path, "w", encoding="utf-8").write(json.dumps(out, ensure_ascii=False, indent=1))
print("questions:", len(out) - 1, "units:", [u["title"] for u in out["_units"]])
