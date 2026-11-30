"""LOCAL end-to-end backend for frontend verification. NEVER Neon.
Runs the real FastAPI app on a scratch PostgreSQL (port 54330) with migrations + seed applied, and swaps ONLY the Google
ID-token verifier for a fake (test credentials 'learner-token' / 'admin-token' / 'newbie-token'). Run from backend/."""
import os
import sys

LOCAL = os.environ.get("E2E_DATABASE_URL", "postgresql://postgres@127.0.0.1:54330/lingotrack_e2e")
os.environ.update(
    DATABASE_URL=LOCAL, DATABASE_URL_DIRECT=LOCAL, JWT_SECRET="e2e-local-secret-" + "x" * 32, GOOGLE_CLIENT_ID="e2e-client.apps.googleusercontent.com",
    GOOGLE_TRANSLATE_API_KEY="", GEMINI_LIVE_API_KEY="", COOKIE_SECURE="false", APP_ENV="development", CORS_ALLOWED_ORIGINS="",
)
PORT = int(os.environ.get("E2E_BACKEND_PORT", "8001"))
if "--gemini" in sys.argv:  # live speaking check: take the Gemini settings from backend/.env WITHOUT printing them
    PORT = 8002
    for line in open(".env", encoding="utf-8"):
        key, _, value = line.strip().partition("=")
        if key in ("GEMINI_LIVE_API_KEY", "GEMINI_LIVE_MODEL"):
            os.environ[key] = value.strip().strip('"').strip("'")
    assert os.environ.get("GEMINI_LIVE_API_KEY"), "no Gemini key in backend/.env"
sys.path.insert(0, os.getcwd())

from urllib.parse import urlsplit  # noqa: E402

from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402

from app.core.config import get_settings  # noqa: E402

assert urlsplit(get_settings().database_url).hostname in ("127.0.0.1", "localhost"), "NOT A LOCAL SCRATCH DB"

if "--prepare" in sys.argv:
    cfg = Config("alembic.ini")
    cfg.set_main_option("script_location", "alembic")
    command.upgrade(cfg, "head")
    from app.seed.content import seed_content
    from app.db.session import get_sessionmaker

    with get_sessionmaker()() as db:
        seed_content(db)
        db.commit()
    print("scratch database migrated and seeded")
    sys.exit(0)

import uvicorn  # noqa: E402

from app.api.deps import get_google_verifier  # noqa: E402
from app.main import create_app  # noqa: E402
from app.services.google_auth import GoogleIdentity  # noqa: E402

IDENTITIES = {
    "learner-token": GoogleIdentity(sub="e2e-learner", email="learner@example.test", name="Lena Learner", picture=None),
    "admin-token": GoogleIdentity(sub="e2e-admin", email="admin@example.test", name="Ada Admin", picture=None),
    "newbie-token": GoogleIdentity(sub="e2e-newbie", email="newbie@example.test", name="Nia Newbie", picture=None),
}


def fake_verifier(credential: str) -> GoogleIdentity:
    from fastapi import HTTPException

    if credential not in IDENTITIES:
        raise HTTPException(401, "Invalid Google credential")
    return IDENTITIES[credential]


app = create_app()
app.dependency_overrides[get_google_verifier] = lambda: fake_verifier
uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
