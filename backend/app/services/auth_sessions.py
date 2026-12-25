"""Server-side rotating refresh session management for native mobile clients."""
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.security import create_access_token, generate_refresh_token, hash_refresh_token
from app.models.refresh_session import RefreshSession
from app.models.user import STATUS_ACTIVE, User
from app.schemas.auth import NativeAuthResponse, UserProfile


def _utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def revoke_session_family(db: Session, family_id: uuid.UUID, *, reason: str, now: datetime | None = None) -> None:
    ts = now or datetime.now(timezone.utc)
    db.execute(
        update(RefreshSession)
        .where(RefreshSession.family_id == family_id, RefreshSession.revoked_at.is_(None))
        .values(revoked_at=ts, revoke_reason=reason)
    )


def revoke_all_user_sessions(db: Session, user_id: uuid.UUID, *, reason: str = "user_disabled") -> None:
    ts = datetime.now(timezone.utc)
    db.execute(
        update(RefreshSession)
        .where(RefreshSession.user_id == user_id, RefreshSession.revoked_at.is_(None))
        .values(revoked_at=ts, revoke_reason=reason)
    )


def issue_native_session(db: Session, user: User, settings: Settings) -> NativeAuthResponse:
    now = datetime.now(timezone.utc)
    session_id = uuid.uuid4()
    raw_refresh = generate_refresh_token()
    refresh_ttl = timedelta(days=settings.native_refresh_token_expire_days)
    max_ttl = timedelta(days=settings.native_refresh_max_lifetime_days)
    expires_at = now + refresh_ttl
    absolute_expires_at = now + max_ttl

    row = RefreshSession(
        id=session_id,
        user_id=user.id,
        family_id=session_id,
        token_hash=hash_refresh_token(raw_refresh, settings),
        expires_at=expires_at,
        absolute_expires_at=absolute_expires_at,
        last_used_at=now,
    )
    db.add(row)
    db.commit()

    access_ttl_minutes = settings.native_access_token_expire_minutes
    access_token = create_access_token(
        user.id,
        settings,
        expires_minutes=access_ttl_minutes,
        session_id=session_id,
    )
    return NativeAuthResponse(
        access_token=access_token,
        token_type="bearer",
        expires_in=access_ttl_minutes * 60,
        refresh_token=raw_refresh,
        refresh_expires_in=int(refresh_ttl.total_seconds()),
        user=UserProfile.model_validate(user),
    )


def rotate_refresh_session(db: Session, raw_refresh_token: str, settings: Settings) -> NativeAuthResponse:
    now = datetime.now(timezone.utc)
    token_hash = hash_refresh_token(raw_refresh_token, settings)
    row = db.scalar(select(RefreshSession).where(RefreshSession.token_hash == token_hash))
    if row is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid refresh token")

    if row.revoked_at is not None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session revoked; please sign in again")

    if row.used_at is not None:
        # Refresh token reuse detected: revoke the entire token family immediately.
        revoke_session_family(db, row.family_id, reason="reuse_detected", now=now)
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session revoked; please sign in again")

    abs_exp = _utc(row.absolute_expires_at)
    cur_exp = _utc(row.expires_at)
    if cur_exp <= now or abs_exp <= now:
        row.revoked_at = now
        row.revoke_reason = "expired"
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired; please sign in again")

    user = db.get(User, row.user_id)
    if user is None:
        revoke_session_family(db, row.family_id, reason="user_missing", now=now)
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    if user.status != STATUS_ACTIVE:
        revoke_session_family(db, row.family_id, reason="user_disabled", now=now)
        db.commit()
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Account disabled")

    claimed = db.execute(
        update(RefreshSession)
        .where(
            RefreshSession.id == row.id,
            RefreshSession.used_at.is_(None),
            RefreshSession.revoked_at.is_(None),
        )
        .values(used_at=now, last_used_at=now)
    )
    if claimed.rowcount != 1:
        db.rollback()
        revoke_session_family(db, row.family_id, reason="reuse_detected", now=now)
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session revoked; please sign in again")

    child_id = uuid.uuid4()
    raw_next = generate_refresh_token()
    refresh_ttl = timedelta(days=settings.native_refresh_token_expire_days)
    next_expires = min(now + refresh_ttl, abs_exp)
    child = RefreshSession(
        id=child_id,
        user_id=user.id,
        family_id=row.family_id,
        token_hash=hash_refresh_token(raw_next, settings),
        expires_at=next_expires,
        absolute_expires_at=abs_exp,
        last_used_at=now,
    )
    db.add(child)
    db.flush()
    db.execute(
        update(RefreshSession)
        .where(RefreshSession.id == row.id)
        .values(replaced_by_id=child_id)
    )
    user.last_active_at = now
    db.commit()
    db.refresh(user)

    access_ttl_minutes = settings.native_access_token_expire_minutes
    access_token = create_access_token(
        user.id,
        settings,
        expires_minutes=access_ttl_minutes,
        session_id=child_id,
    )
    remaining_refresh = max(1, int((next_expires - now).total_seconds()))
    return NativeAuthResponse(
        access_token=access_token,
        token_type="bearer",
        expires_in=access_ttl_minutes * 60,
        refresh_token=raw_next,
        refresh_expires_in=remaining_refresh,
        user=UserProfile.model_validate(user),
    )


def revoke_from_logout(
    db: Session,
    settings: Settings,
    *,
    session_id: uuid.UUID | None = None,
    raw_refresh_token: str | None = None,
) -> None:
    now = datetime.now(timezone.utc)
    changed = False
    if session_id is not None:
        rs = db.get(RefreshSession, session_id)
        if rs is not None:
            revoke_session_family(db, rs.family_id, reason="logout", now=now)
            changed = True
    if raw_refresh_token:
        rs = db.scalar(
            select(RefreshSession).where(RefreshSession.token_hash == hash_refresh_token(raw_refresh_token, settings))
        )
        if rs is not None:
            revoke_session_family(db, rs.family_id, reason="logout", now=now)
            changed = True
    if changed:
        db.commit()


def is_native_session_active(db: Session, session_id: uuid.UUID, user_id: uuid.UUID) -> bool:
    rs = db.get(RefreshSession, session_id)
    if rs is None or rs.user_id != user_id or rs.revoked_at is not None:
        return False
    now = datetime.now(timezone.utc)
    return _utc(rs.expires_at) > now and _utc(rs.absolute_expires_at) > now
