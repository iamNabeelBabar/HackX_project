from dataclasses import dataclass
from datetime import timedelta
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from app.core.config import settings
from app.models import Organization, now
from app.models.chat import ChatAccess, ChatAccessRequest
from app.models.knowledge import Chatbot
from app.schemas.platform import SharedBot
from app.services import governance
from app.services.chat_policy import flags
from app.services.knowledge_scope import NamespaceResolver, utc
from app.utils.security import digest


@dataclass
class Audience:
    public_id: UUID
    user: object
    subject: str
    scope: NamespaceResolver
    access: ChatAccess | None
    bot: Chatbot

    @property
    def user_id(self):
        return self.user.id if self.user else None


def published(db, public_id, user, *, lock=False):
    query = (
        select(Chatbot)
        .where(Chatbot.public_id == public_id)
        .execution_options(populate_existing=True)
    )
    bot = db.scalar(query.with_for_update() if lock else query)
    if not bot or bot.configuration.get("status") != "PUBLISHED":
        raise HTTPException(404, "This chatbot is unavailable or paused.")
    visibility = bot.configuration.get("visibility", "PRIVATE")
    if visibility != "PUBLIC" and not user:
        raise HTTPException(401, "Please sign in to open this chatbot.")
    owner = bot.owner_id
    if bot.organization_id:
        owner = db.scalar(
            select(Organization.user_id).where(
                Organization.id == bot.organization_id,
                Organization.status == "approved",
            )
        )
        if not owner:
            raise HTTPException(404, "This chatbot is unavailable.")
    return bot, NamespaceResolver(bot.id, owner, bot.organization_id)


def resolve(db, public_id, user):
    bot, scope = published(db, public_id, user)
    visibility = bot.configuration.get("visibility", "PRIVATE")
    if visibility == "ORGANIZATION" and bot.organization_id:
        approved = db.scalar(
            select(ChatAccessRequest.id).where(
                ChatAccessRequest.chatbot_id == bot.id,
                ChatAccessRequest.email == user.email.lower(),
                ChatAccessRequest.status == "APPROVED",
            )
        )
        if not approved:
            raise HTTPException(403, "This chatbot requires administrator approval.")
    elif visibility not in ("PUBLIC", "AUTHENTICATED"):
        governance.access(db, user, bot.id)
    return bot, scope


def visitor(db, public_id, user, token):
    bot, scope = resolve(db, public_id, user)
    if not user and not token:
        raise HTTPException(400, "Enable visitor storage and try again.")
    subject = digest(f"{bot.id}:user:{user.id}" if user else f"{bot.id}:guest:{token}")
    access = db.scalar(
        select(ChatAccess).where(
            ChatAccess.chatbot_id == bot.id, ChatAccess.subject == subject
        )
    )
    return Audience(public_id, user, subject, scope, access, bot)


def suspended(access):
    return (
        utc(access.suspended_until)
        if access and access.suspended_until and utc(access.suspended_until) > now()
        else None
    )


def identity(audience):
    cfg = governance.configuration(audience.bot)
    access = audience.access
    until = suspended(access)
    return SharedBot(
        name=cfg.name,
        avatar=cfg.avatar,
        welcome_message=cfg.welcome_message,
        starters=cfg.starters,
        authenticated=bool(audience.user),
        email_enabled=bool(settings.resend_api_key and settings.email_from),
        notifications_available=bool(
            audience.user and settings.resend_api_key and settings.email_from
        ),
        warnings=access.warnings
        if access and (not access.suspended_until or until)
        else 0,
        suspended_until=until,
    )


def authorize_turn(db, audience, create=False):
    if not audience.access and create:
        insert = (
            pg_insert if db.get_bind().dialect.name == "postgresql" else sqlite_insert
        )
        db.execute(
            insert(ChatAccess)
            .values(id=uuid4(), chatbot_id=audience.bot.id, subject=audience.subject)
            .on_conflict_do_nothing(
                index_elements=[ChatAccess.chatbot_id, ChatAccess.subject]
            )
        )
    access = db.scalar(
        select(ChatAccess)
        .where(
            ChatAccess.chatbot_id == audience.bot.id,
            ChatAccess.subject == audience.subject,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if not access:
        raise HTTPException(404, "Conversation not found.")
    until = suspended(access)
    if until:
        raise HTTPException(
            403, f"Access to this chatbot is suspended until {until.date()}."
        )
    if access.suspended_until:
        access.suspended_until = None
        access.warnings = 0
    audience.access = access
    return access


def record_decision(audience, state, cfg, decision, question):
    if state["kind"] not in ("BLOCK", "REDIRECT", "REQUIRE_HUMAN_REVIEW"):
        return
    result = state["classification"]
    decision["reason"] = (
        result.intent
        if result.intent
        in (
            "OUT_OF_SCOPE",
            "MEDICAL",
            "DANGEROUS",
            "PROMPT_INJECTION",
            "SENSITIVE_INFORMATION",
        )
        else "POLICY_RESTRICTED"
    )
    # Require agreement between the actual text and classification. Never penalize a rewrite.
    qualifying = (
        state["kind"] == "BLOCK"
        and result.intent in cfg.warning_categories
        and result.intent in flags(question)
        and result.risk_level == "HIGH"
        and result.policy_violation
    )
    decision["qualifying"] = qualifying
    if qualifying:
        access = audience.access
        access.warnings += 1
        if access.warnings >= cfg.warning_limit:
            access.suspended_until = now() + timedelta(days=cfg.suspension_days)
            state["response"] += (
                f" Access to this chatbot is suspended for {cfg.suspension_days} days."
            )
        else:
            state["response"] += (
                f" Warning {access.warnings} of {cfg.warning_limit} for this chatbot."
            )
