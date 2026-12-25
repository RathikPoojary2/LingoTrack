import logging
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.achievements import router as achievements_router
from app.api.admin_analytics import router as admin_analytics_router
from app.api.admin_content import router as admin_content_router
from app.api.admin_email import router as admin_email_router
from app.api.admin_languages import router as admin_languages_router
from app.api.admin_questions import router as admin_questions_router
from app.api.admin_users import router as admin_users_router
from app.api.admin_history import router as admin_history_router
from app.api.auth import router as auth_router
from app.api.courses import router as courses_router
from app.api.dashboard import router as dashboard_router
from app.api.history import router as history_router
from app.api.email_prefs import router as email_prefs_router
from app.api.email_public import router as email_public_router
from app.api.languages import router as languages_router
from app.api.units import router as units_router
from app.api.onboarding import router as onboarding_router
from app.api.practice import router as practice_router
from app.api.progress import router as progress_router
from app.api.revision import router as revision_router
from app.api.settings import router as settings_router
from app.api.assistant import router as assistant_router
from app.api.speaking import router as speaking_router
from app.api.translations import router as translations_router
from app.core.config import get_settings
from app.core.errors import register_exception_handlers
from app.db.session import dispose_engine, get_db, get_sessionmaker
from app.services import speaking_journal
from app.services.email_scheduler import build_scheduler

logger = logging.getLogger(__name__)


def expected_heads() -> list[str]:
    """The migration head(s) this code needs, read from the bundled Alembic scripts."""
    from pathlib import Path

    from alembic.config import Config
    from alembic.script import ScriptDirectory

    backend = Path(__file__).resolve().parent.parent
    config = Config(str(backend / "alembic.ini"))
    config.set_main_option("script_location", str(backend / "alembic"))
    return ScriptDirectory.from_config(config).get_heads()


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: validate configuration only. No database or external API calls.
    settings = get_settings()
    speaking_journal.clear_shutdown_signal()
    logger.info("Starting %s (%s)", settings.app_name, settings.app_env)
    # Optional (EMAIL_SCHEDULER=true): the email agent runs inside this process instead of an external cron job.
    scheduler = build_scheduler(settings, lambda: get_sessionmaker()())  # lazy: no database engine is created unless a pass actually runs
    if scheduler is not None:
        scheduler.start()
    yield
    # Shutdown: stop the scheduler, let active speaking journal workers finish committing, then dispose connections.
    if scheduler is not None:
        await scheduler.stop()
    speaking_journal.shutdown_journal_workers(timeout_seconds=10.0)
    dispose_engine()
    logger.info("Shutdown complete")


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title=settings.app_name, lifespan=lifespan)
    register_exception_handlers(app)
    if settings.cors_origins:
        app.add_middleware(
            CORSMiddleware, allow_origins=settings.cors_origins, allow_credentials=True,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"], allow_headers=["Content-Type", "Authorization"],
        )
    app.include_router(auth_router)
    app.include_router(languages_router)
    app.include_router(onboarding_router)
    app.include_router(courses_router)
    app.include_router(units_router)
    app.include_router(progress_router)
    app.include_router(dashboard_router)
    app.include_router(revision_router)
    app.include_router(practice_router)
    app.include_router(translations_router)
    app.include_router(achievements_router)
    app.include_router(settings_router)
    app.include_router(speaking_router)
    app.include_router(assistant_router)
    app.include_router(history_router)
    app.include_router(email_public_router)
    app.include_router(email_prefs_router)
    for admin_router in (admin_users_router, admin_languages_router, admin_content_router, admin_questions_router, admin_analytics_router, admin_history_router, admin_email_router):
        app.include_router(admin_router)  # every admin router carries the require_admin dependency

    @app.get("/health", tags=["health"])
    def health() -> dict[str, str]:
        return {"status": "ok", "service": settings.app_name}

    @app.get("/ready", tags=["health"], summary="Readiness: the database answers and its schema matches this code")
    def ready(db: Session = Depends(get_db)):
        # Generic answers only: never return driver messages, URLs or revisions-in-detail to a client.
        try:
            db.execute(text("select 1"))
            live = db.execute(text("select version_num from alembic_version")).scalars().all()
        except Exception:  # noqa: BLE001
            db.rollback()
            return JSONResponse(status_code=503, content={"status": "unavailable"})
        if sorted(live) != sorted(expected_heads()):
            return JSONResponse(status_code=503, content={"status": "schema_mismatch"})
        return {"status": "ready"}

    return app


app = create_app()
