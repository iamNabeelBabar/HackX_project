from urllib.parse import urlencode
from uuid import UUID

import httpx2
from authlib.integrations.base_client.errors import OAuthError
from authlib.integrations.starlette_client import OAuth
from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from starlette.concurrency import run_in_threadpool

from app.core.config import limiter, settings
from app.models import Login, User
from app.routers.dependencies import DB, Current
from app.schemas import Code, Credentials, Reset, Signup
from app.services import auth
from app.utils.security import digest, dummy, passwords

router = APIRouter(prefix="/auth", tags=["Authentication"])
oauth = OAuth()
google = oauth.register(
    "google",
    client_id=settings.google_client_id,
    client_secret=settings.google_client_secret,
    server_metadata_url="https://accounts.google.com/.well-known/openid-configuration",
    client_kwargs={"scope": "openid email profile", "code_challenge_method": "S256"},
)


@router.post("/code")
@limiter.limit("5/minute")
def code(request: Request, data: Code, db: DB):
    auth.issue(db, data.email, data.purpose)
    return {"sent": True}


@router.post("/signup")
@limiter.limit("10/minute")
def signup(request: Request, data: Signup, response: Response, db: DB):
    auth.verify(db, data.email, "signup", data.code)
    if db.scalar(select(User.id).where(User.email == data.email)):
        raise HTTPException(409, "Already registered. Sign in instead.")
    return auth.login(
        db,
        User(
            name=data.name.strip(),
            email=data.email,
            password_hash=passwords.hash(data.password),
        ),
        response,
        "signup",
    )


@router.post("/signin")
@limiter.limit("10/minute")
def signin(request: Request, data: Credentials, response: Response, db: DB):
    user = db.scalar(select(User).where(User.email == data.email).with_for_update())
    hashed = user.password_hash if user else None
    if not passwords.verify(data.password, hashed or dummy) or not hashed:
        raise HTTPException(
            401,
            "Incorrect email or password. If you registered with Google, use Google sign-in.",
        )
    return auth.login(db, user, response, "password")


@router.post("/reset")
@limiter.limit("10/minute")
def reset(request: Request, data: Reset, response: Response, db: DB):
    auth.verify(db, data.email, "reset", data.code)
    user = db.scalar(select(User).where(User.email == data.email).with_for_update())
    if not user or not user.password_hash:
        raise HTTPException(
            400, "No password account found. Use Google sign-in or register first."
        )
    user.password_hash = passwords.hash(data.password)
    db.execute(update(Login).where(Login.user_id == user.id).values(token=None))
    return auth.login(db, user, response, "reset")


@router.get("/me")
def me(request: Request, user: Current):
    return {**auth.profile(user), "session_seconds": request.state.session_seconds}


@router.post("/logout")
def logout(request: Request, response: Response, db: DB):
    db.execute(
        update(Login)
        .where(Login.token == digest(request.cookies.get("sb_session", "")))
        .values(token=None)
    )
    db.commit()
    response.delete_cookie("sb_session")
    return {"ok": True}


def chat_target(value: str | None) -> str | None:
    if not value:
        return None
    bot, marker, thread = value.partition("#")
    try:
        return str(UUID(bot)) + ("#" + str(UUID(thread)) if marker else "")
    except ValueError:
        return None


def signin_error(error: str, chat: str | None):
    params = {"error": error}
    if chat:
        params["chat"] = chat
    return RedirectResponse(
        settings.frontend_url + "/organization/sign-in?" + urlencode(params)
    )


@router.get("/google")
async def start(request: Request, chat: str | None = None):
    target = chat_target(chat)
    callback_url = settings.api_url + "/auth/google/callback"
    try:
        # Keep the destination in the signed OAuth state for this tab only.
        data = await google.create_authorization_url(
            callback_url, prompt="select_account"
        )
        await google.save_authorize_data(
            request, redirect_uri=callback_url, chat_return=target, **data
        )
        return RedirectResponse(data["url"], status_code=302)
    except (OAuthError, httpx2.HTTPError):
        return signin_error("google", target)


@router.get("/google/callback")
async def callback(request: Request, db: DB):
    state = await google.framework.get_state_data(
        request.session, request.query_params.get("state")
    )
    target = chat_target((state or {}).get("chat_return"))
    try:
        token = await google.authorize_access_token(request)
        claims = token["userinfo"]
        if claims.get("email_verified") is not True:
            return signin_error("unverified", target)
        response = RedirectResponse(settings.frontend_url)
        profile = await run_in_threadpool(auth.google_login, db, claims, response)
        path = "/chat/" + target if target else profile["path"]
        response.headers["location"] = settings.frontend_url + path
        return response
    except (HTTPException, IntegrityError):
        return signin_error("existing", target)
    except (OAuthError, httpx2.HTTPError, KeyError, ValueError):
        return signin_error("google", target)
