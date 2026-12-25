from fastapi import APIRouter, BackgroundTasks, HTTPException, Request
from sqlalchemy import select

from app.core.config import limiter, settings
from app.models import Organization
from app.routers.dependencies import DB, Current
from app.schemas import Application, Suggestion, SuggestionInput
from app.services import mail, purpose
from app.services import organizations as service

router = APIRouter(tags=["Accounts"])


@router.post("/individual")
def individual(user: Current, db: DB):
    user = service.owner(db, user)
    if user.kind == "organization":
        raise HTTPException(409, "This account already belongs to an organization.")
    user.kind = "individual"
    db.commit()
    return {"path": "/individual"}


@router.get("/organization")
def registration(user: Current, db: DB):
    item = db.scalar(select(Organization).where(Organization.user_id == user.id))
    return {"email": user.email, "kind": user.kind, "request": service.serialize(item)}


@router.post("/organization")
def register(
    data: Application,
    user: Current,
    db: DB,
    tasks: BackgroundTasks,
    revision: int | None = None,
    convert_individual: bool = False,
):
    result = service.submit(
        db, user, data, revision, convert_individual=convert_individual
    )
    if settings.super_admin_email:
        tasks.add_task(
            mail.notify,
            settings.super_admin_email,
            "New organization request",
            "Review the request at " + settings.frontend_url + "/super-admin",
        )
    return result


@router.get("/organization/dashboard")
def dashboard(user: Current, db: DB):
    item = db.scalar(
        select(Organization).where(
            Organization.user_id == user.id, Organization.status == "approved"
        )
    )
    if not item:
        raise HTTPException(403, "An approved organization is required.")
    return service.serialize(item)


@router.post("/organization/suggest-purpose", response_model=Suggestion)
@limiter.limit("5/minute")
async def suggest_purpose(
    request: Request, data: SuggestionInput, user: Current, db: DB
):
    # Release the authentication read transaction before waiting on OpenAI.
    actor=user.id
    org=db.scalar(select(Organization.id).where(Organization.user_id==actor))
    db.rollback()
    return await purpose.suggest(data.organization_description, data.type_label,db=db,actor=actor,organization_id=org)
