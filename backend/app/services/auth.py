import secrets
from datetime import UTC, timedelta

from fastapi import HTTPException, Response
from sqlalchemy import select

from app.core.config import settings
from app.models import Challenge, Login, User, now
from app.services import mail
from app.utils.security import digest, is_admin


def issue(db, email, purpose):
    value = f"{secrets.randbelow(1000000):06}"
    expires = now() + timedelta(minutes=10)
    item = db.get(Challenge, (email, purpose), with_for_update=True)
    if item and (
        item.expires if item.expires.tzinfo else item.expires.replace(tzinfo=UTC)
    ) > expires - timedelta(seconds=60):
        raise HTTPException(429, "Wait one minute before requesting another code.")
    if not item:
        item = Challenge(email=email, purpose=purpose)
        db.add(item)
    item.digest = digest(email + purpose + value)
    item.expires = expires
    item.attempts = 0
    db.flush()
    label = "registration" if purpose == "signup" else "password reset"
    mail.send(
        email,
        "ShadowByte AI " + label,
        f"Your {label} code is {value}. It expires in 10 minutes. Do not share this code.",
    )
    db.commit()


def verify(db, email, purpose, value):
    item = db.get(Challenge, (email, purpose), with_for_update=True)
    error = HTTPException(
        400, "Code invalid or expired. Request a new code after five attempts."
    )
    if (
        not item
        or item.attempts >= 5
        or (item.expires if item.expires.tzinfo else item.expires.replace(tzinfo=UTC))
        <= now()
    ):
        raise error
    if not secrets.compare_digest(item.digest, digest(email + purpose + value)):
        item.attempts += 1
        db.commit()
        raise error
    db.delete(item)


def profile(user):
    admin = is_admin(user.email)
    path = (
        "/super-admin"
        if admin
        else "/organization"
        if user.kind == "organization"
        else "/account-type"
    )
    return {
        "name": user.name,
        "email": user.email,
        "admin": admin,
        "kind": user.kind,
        "path": path,
    }


def login(db, user, response: Response, method):
    token = secrets.token_urlsafe(32)
    user.last_login = now()
    db.add(user)
    db.flush()
    db.add(
        Login(
            user_id=user.id,
            token=digest(token),
            method=method,
            expires=now() + timedelta(days=7),
        )
    )
    db.commit()
    response.set_cookie(
        "sb_session",
        token,
        httponly=True,
        secure=settings.secure,
        samesite="lax",
        max_age=604800,
    )
    return profile(user)


def google_login(db, claims, response):
    email = claims["email"].lower()
    user = db.scalar(select(User).where(User.google_id == claims["sub"]))
    if user and user.email != email:
        raise HTTPException(409, "Google email changed.")
    if not user:
        if db.scalar(select(User.id).where(User.email == email)):
            raise HTTPException(409, "Use your existing sign-in method.")
        user = User(
            email=email, name=claims.get("name") or email, google_id=claims["sub"]
        )
    return login(db, user, response, "google")
