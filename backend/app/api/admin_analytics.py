from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.db.session import get_db
from app.schemas.admin import Analytics, Overview
from app.services import admin_analytics

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_admin)])


@router.get("/overview", response_model=Overview, summary="Live platform totals")
def get_overview(db: Session = Depends(get_db)):
    return admin_analytics.overview(db)


@router.get("/analytics", response_model=Analytics, summary="Aggregated metrics over the last N days (UTC)")
def get_analytics(days: int = Query(default=30, ge=1, le=365), db: Session = Depends(get_db)):
    return admin_analytics.analytics(db, days)
