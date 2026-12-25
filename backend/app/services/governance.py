from uuid import uuid4

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import or_, select

from app.models import Organization, User, now
from app.models.chat import Policy, PolicyChange
from app.models.knowledge import Chatbot
from app.schemas.governance import ChatbotConfiguration, PolicyDefinition, PolicyOut
from app.services.knowledge_scope import NamespaceResolver
from app.utils.security import is_admin


def access(db, user, bot_id, lock=False):
    return NamespaceResolver.resolve(db, user, bot_id, lock, allow_assignment=True)


def configuration(bot):
    return ChatbotConfiguration(name=bot.name, **bot.configuration)


def configure(db, user, bot_id, data):
    scope = access(db, user, bot_id, True)
    bot = db.get(Chatbot, bot_id)
    try:
        cfg = ChatbotConfiguration.model_validate(
            configuration(bot).model_dump() | data
        )
    except ValidationError as exc:
        raise HTTPException(422, exc.errors()[0]["msg"]) from None
    if not scope.organization_id and cfg.visibility == "ORGANIZATION":
        raise HTTPException(422, "Choose private visibility for an individual chatbot.")
    if cfg.status == "PUBLISHED":
        from app.services.chat_retrieval import authorized

        if not cfg.purpose:
            raise HTTPException(422, "Add a purpose before publishing.")
        if not db.scalar(authorized(scope, cfg, None).limit(1)):
            raise HTTPException(
                409,
                "Add active, indexed knowledge of a selected type before publishing.",
            )
        bot.public_id = bot.public_id or uuid4()
    bot.name = cfg.name
    bot.configuration = cfg.model_dump(exclude={"name"})
    db.commit()
    return cfg


def assign(db, user, bot_id, target):
    scope = NamespaceResolver.resolve(db, user, bot_id, True)
    if not scope.organization_id:
        raise HTTPException(
            403, "Only an organization administrator can assign a manager."
        )
    if target is not None:
        account = db.get(User, target)
        NamespaceResolver.workspace(db, account, "individual")
    db.get(Chatbot, bot_id).assigned_user_id = target
    db.commit()


def policies(db, scope):
    # A scope with no organization must never match a different organization's rules.
    rows = db.scalars(
        select(Policy)
        .where(
            Policy.deleted_at.is_(None),
            Policy.enabled.is_(True),
            or_(
                Policy.organization_id.is_(None),
                Policy.organization_id == scope.organization_id,
            ),
            or_(Policy.chatbot_id.is_(None), Policy.chatbot_id == scope.chatbot_id),
        )
        .order_by(Policy.created_at, Policy.id)
        .limit(33)
        .execution_options(populate_existing=True)
    ).all()
    if len(rows) > 32:
        raise HTTPException(
            503,
            "Too many applicable policies. Ask an administrator to consolidate them.",
        )
    return sorted(
        rows, key=lambda p: ("PLATFORM", "ORGANIZATION", "OWNER").index(p.level)
    )


def output(row):
    return PolicyOut(
        **row.definition,
        enabled=row.enabled,
        level=row.level,
        id=row.id,
        version=row.version,
        created_by=row.created_by,
        created_at=row.created_at,
        updated_at=row.updated_at,
        organization_id=row.organization_id,
        chatbot_id=row.chatbot_id,
    )


def managed(db, user, level, bot_id=None):
    rows = select(Policy).where(Policy.level == level, Policy.deleted_at.is_(None))
    if level == "PLATFORM":
        if not is_admin(user.email):
            raise HTTPException(403, "Super Admin access required.")
    elif level == "ORGANIZATION":
        rows = rows.where(
            Policy.organization_id
            == NamespaceResolver.workspace(db, user, "organization")
        )
    else:
        access(db, user, bot_id)
        rows = rows.where(Policy.chatbot_id == bot_id)
    return rows


def persist(db, user, row):
    db.flush()
    out = output(row)
    db.add(
        PolicyChange(
            policy_id=row.id,
            actor=user.id,
            version=row.version,
            snapshot=out.model_dump(mode="json")
            | {"deleted": row.deleted_at is not None},
        )
    )
    db.commit()
    return out


def create(db, user, level, data, bot_id=None):
    managed(db, user, level, bot_id)
    org = getattr(data, "organization_id", None)
    target = getattr(data, "chatbot_id", None) or bot_id
    if level == "ORGANIZATION":
        own = NamespaceResolver.workspace(db, user, "organization")
        if org not in (None, own):
            raise HTTPException(403, "Invalid organization.")
        org = own
    if org is not None and not db.get(Organization, org):
        raise HTTPException(404, "Organization not found.")
    if target:
        bot = db.get(Chatbot, target)
        if not bot or (org is not None and bot.organization_id != org):
            raise HTTPException(404, "Chatbot not found.")
        org = bot.organization_id
    row = Policy(
        level=level,
        created_by=user.id,
        organization_id=org,
        chatbot_id=target,
        definition=data.model_dump(
            exclude={"enabled", "organization_id", "chatbot_id"}
        ),
        enabled=data.enabled,
    )
    db.add(row)
    return persist(db, user, row)


def change(db, user, key, patch=None):
    row = db.scalar(
        select(Policy)
        .where(Policy.id == key, Policy.deleted_at.is_(None))
        .with_for_update()
    )
    if not row or not db.scalar(
        managed(db, user, row.level, row.chatbot_id).where(Policy.id == key)
    ):
        raise HTTPException(404, "Policy not found.")
    if patch is None:
        row.enabled = False
        row.deleted_at = now()
    else:
        data = PolicyDefinition(**(row.definition | {"enabled": row.enabled} | patch))
        row.definition = data.model_dump(exclude={"enabled"})
        row.enabled = data.enabled
    row.updated_at = now()
    row.version += 1
    return persist(db, user, row)
