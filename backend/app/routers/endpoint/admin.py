from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Query

from app.core.config import settings
from app.routers.dependencies import DB, Admin
from app.schemas import Decision
from app.services import admin as directory
from app.services import mail
from app.services import organizations as service

router = APIRouter(prefix="/admin", tags=["Super Admin"])
Page = Annotated[int, Query(ge=1)]


@router.get("/overview")
def overview(
    admin: Admin,
    db: DB,
    status: Literal["pending", "approved", "rejected"] = "pending",
    page: Page = 1,
    users_page: Page = 1,
    search: Annotated[str, Query(max_length=254)] = "",
):
    return directory.overview(db, status, page, users_page, search)


@router.get("/users")
def users(
    admin: Admin,
    db: DB,
    page: Page = 1,
    search: Annotated[str, Query(max_length=254)] = "",
    role: Literal["", "Super Admin", "individual", "organization", "unselected"] = "",
    method: Literal["", "Email", "Google"] = "",
):
    return directory.directory(db, page, search, role, method, count=True)


@router.get("/users/{user_id}/logins")
def history(user_id: int, admin: Admin, db: DB, page: Page = 1):
    return directory.history(db, user_id, page)


@router.post("/requests/{item_id}")
def decide(item_id: int, data: Decision, admin: Admin, db: DB, tasks: BackgroundTasks):
    email = service.decide(db, admin, item_id, data)
    tasks.add_task(
        mail.notify,
        email,
        "Organization request " + data.status,
        "Sign in to see your decision and next steps at "
        + settings.frontend_url
        + "/organization",
    )
    return {"status": data.status}
