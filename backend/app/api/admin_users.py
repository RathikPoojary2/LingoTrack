import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.db.session import get_db
from app.models.user import User
from app.schemas.admin import AdminUserDetail, AdminUserPage, StatusUpdate
from app.services import admin_users

# Every route in this router is admin-only (role read from the database on each request).
router = APIRouter(prefix="/admin/users", tags=["admin"], dependencies=[Depends(require_admin)])


@router.get("", response_model=AdminUserPage, summary="Search users")
def list_users(
    q: str | None = Query(default=None, max_length=100),
    status: Literal["active", "disabled"] | None = None,
    role: Literal["learner", "admin"] | None = None,
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    return admin_users.list_users(db, q, status, role, limit, offset)


@router.get("/{user_id}", response_model=AdminUserDetail, summary="One user with learning progress")
def get_user(user_id: uuid.UUID, db: Session = Depends(get_db)):
    return admin_users.get_user(db, user_id)


@router.patch("/{user_id}/status", response_model=AdminUserDetail, summary="Enable or disable a learner account")
def update_status(user_id: uuid.UUID, body: StatusUpdate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return admin_users.set_status(db, admin, user_id, body.status)
