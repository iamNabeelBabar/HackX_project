from datetime import UTC
from typing import Annotated

from fastapi import Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import database
from app.models import Login, User, now
from app.utils.security import digest, is_admin

DB = Annotated[Session, Depends(database)]


def optional_user(request: Request, db: DB):
    token = request.cookies.get("sb_session")
    row = (
        token
        and db.execute(
            select(User, Login.expires)
            .join(Login)
            .where(Login.token == digest(token), Login.expires > now())
        ).first()
    )
    if not row:
        return None
    user, expires = row
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=UTC)
    request.state.session_seconds = max(1, int((expires - now()).total_seconds()))
    return user


def authenticated(request: Request, db: DB):
    user = optional_user(request, db)
    if not user:
        raise HTTPException(401, "Sign in to continue. Your session may have expired.")
    return user


Current = Annotated[User, Depends(authenticated)]


def administrator(user: Current):
    if not is_admin(user.email):
        raise HTTPException(403, "This account does not have Super Admin access.")
    return user


Admin = Annotated[User, Depends(administrator)]
