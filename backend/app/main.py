import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from starlette.middleware.sessions import SessionMiddleware

from app.core.config import limiter, settings
from app.routers.endpoint import (
    admin,
    auth,
    chat,
    governance,
    intelligence,
    knowledge,
    organizations,
    platform,
)

app = FastAPI(title="ShadowByte AI", version="1")
app.state.limiter = limiter
app.add_middleware(
    SessionMiddleware,
    secret_key=settings.session_secret,
    session_cookie="sb_oauth",
    max_age=600,
    https_only=settings.secure,
)


@app.middleware("http")
async def protect(request: Request, call_next):
    if request.method in {"POST", "PUT", "PATCH", "DELETE"} and (
        request.headers.get("x-shadow-request") != "1"
        or request.headers.get("origin", settings.frontend_url) != settings.frontend_url
    ):
        return JSONResponse({"detail": "Untrusted request origin."}, 403)
    if request.url.path.startswith(
        ("/api/v1/chatbots", "/api/v1/shared/")
    ) and request.method in {
        "POST",
        "PATCH",
        "PUT",
    }:
        length = request.headers.get("content-length", "")
        if not length.isdigit() or len(length) > 12:
            return JSONResponse({"detail": "Content-Length required."}, 411)
        limit = (
            32768
            if request.url.path.startswith("/api/v1/shared/")
            else (settings.knowledge_max_upload_size_mb + 1) * 1024**2
        )
        if int(length) > limit:
            return JSONResponse({"detail": "Upload too large."}, 413)
    try:
        response = await call_next(request)
    except Exception as exc:  # noqa: BLE001 - redact unexpected failures at the API boundary
        logging.getLogger(__name__).error("Request failed (%s)", type(exc).__name__)
        return JSONResponse({"detail": "Unexpected service error. Please retry."}, 500)
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_url],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Content-Type", "X-Shadow-Request", "X-Chat-Visitor"],
)


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    fields = {
        str(err["loc"][-1]): err["msg"].removeprefix("Value error, ")
        for err in exc.errors()
    }
    key = next(iter(fields))
    return JSONResponse(
        {
            "detail": key.replace("_", " ").capitalize() + ": " + fields[key],
            "fields": fields,
        },
        422,
    )


@app.exception_handler(RateLimitExceeded)
async def limited(request, exc):
    return JSONResponse(
        {"detail": "Too many attempts. Wait a minute and try again."}, 429
    )


@app.exception_handler(IntegrityError)
async def conflict(request, exc):
    return JSONResponse(
        {"detail": "Record already exists or changed. Refresh and try again."}, 409
    )


@app.exception_handler(SQLAlchemyError)
async def unavailable(request, exc):
    return JSONResponse(
        {"detail": "Database unavailable. Please retry in a moment."}, 503
    )


@app.get("/health")
def health():
    return {"service": "shadowbyte", "version": 1}


for module in (
    auth,
    organizations,
    admin,
    knowledge,
    intelligence,
    governance,
    chat,
    platform,
):
    app.include_router(module.router)
