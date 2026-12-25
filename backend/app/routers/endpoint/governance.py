from uuid import UUID

from fastapi import APIRouter, Query
from sqlalchemy import select

from app.models import Organization
from app.models.chat import Policy
from app.models.knowledge import Chatbot
from app.routers.dependencies import DB, Admin, Current
from app.schemas.governance import (
    Assignment,
    ChatbotConfiguration,
    ConfigurationPatch,
    PolicyCreate,
    PolicyDefinition,
    PolicyOut,
    PolicyPatch,
)
from app.schemas.knowledge import BotSummary
from app.services import governance as service

router = APIRouter(prefix="/api/v1", tags=["Governance"])


@router.get("/chatbots/{chatbot_id}/configuration")
def configuration(chatbot_id: UUID, db: DB, user: Current) -> ChatbotConfiguration:
    service.access(db, user, chatbot_id)
    return service.configuration(db.get(Chatbot, chatbot_id))


@router.patch("/chatbots/{chatbot_id}/configuration")
def configure(
    chatbot_id: UUID, data: ConfigurationPatch, db: DB, user: Current
) -> ChatbotConfiguration:
    return service.configure(db, user, chatbot_id, data.model_dump(exclude_unset=True))


@router.put("/chatbots/{chatbot_id}/assignment", status_code=204)
def assign(chatbot_id: UUID, data: Assignment, db: DB, user: Current):
    service.assign(db, user, chatbot_id, data.user_id)


@router.get("/assigned-chatbots", response_model=list[BotSummary])
def assignments(db: DB, user: Current, offset: int = Query(0, ge=0)):
    return db.scalars(
        select(Chatbot)
        .join(Organization)
        .where(Organization.status == "approved", Chatbot.assigned_user_id == user.id)
        .order_by(Chatbot.id)
        .offset(offset)
        .limit(100)
    ).all()


def listing(db, user, level, offset, bot=None):
    rows = service.managed(db, user, level, bot).order_by(
        Policy.created_at.desc(), Policy.id
    )
    return [service.output(p) for p in db.scalars(rows.offset(offset).limit(100))]


@router.get("/admin/policies")
def platform(db: DB, user: Admin, offset: int = Query(0, ge=0)) -> list[PolicyOut]:
    return listing(db, user, "PLATFORM", offset)


@router.post("/admin/policies", status_code=201)
def platform_create(db: DB, user: Admin, data: PolicyCreate) -> PolicyOut:
    return service.create(db, user, "PLATFORM", data)


@router.get("/organization/policies")
def organization(
    db: DB, user: Current, offset: int = Query(0, ge=0)
) -> list[PolicyOut]:
    return listing(db, user, "ORGANIZATION", offset)


@router.post("/organization/policies", status_code=201)
def org_create(db: DB, user: Current, data: PolicyCreate) -> PolicyOut:
    return service.create(db, user, "ORGANIZATION", data)


@router.get("/chatbots/{chatbot_id}/policies")
def own(
    chatbot_id: UUID, db: DB, user: Current, offset: int = Query(0, ge=0)
) -> list[PolicyOut]:
    return listing(db, user, "OWNER", offset, chatbot_id)


@router.post("/chatbots/{chatbot_id}/policies", status_code=201)
def own_create(
    chatbot_id: UUID, db: DB, user: Current, data: PolicyDefinition
) -> PolicyOut:
    return service.create(db, user, "OWNER", data, chatbot_id)


@router.patch("/policies/{policy_id}")
def update(policy_id: UUID, data: PolicyPatch, db: DB, user: Current) -> PolicyOut:
    return service.change(db, user, policy_id, data.model_dump(exclude_unset=True))


@router.delete("/policies/{policy_id}", status_code=204)
def remove(policy_id: UUID, db: DB, user: Current):
    service.change(db, user, policy_id)
