"""Organization chatbot access is independent of workspace membership and moderation."""

from fastapi import HTTPException
from sqlalchemy import func, select

from app.core.config import settings
from app.models import User, now
from app.models.chat import ChatAccessRequest
from app.models.knowledge import Chatbot
from app.schemas.platform import AccessEntry, AccessResult, AccessState, PermissionBot
from app.services import mail, publishing
from app.services.knowledge_scope import NamespaceResolver


def request_access(db, user, public_id, submit=False):
    bot, scope = publishing.published(db, public_id, user, lock=submit)
    if (
        not scope.organization_id
        or bot.configuration.get("visibility") != "ORGANIZATION"
    ):
        raise HTTPException(404, "This chatbot does not accept access requests.")
    query = select(ChatAccessRequest).where(
        ChatAccessRequest.chatbot_id == bot.id,
        ChatAccessRequest.email == user.email.lower(),
    )
    row = db.scalar(query.with_for_update() if submit else query)
    if submit:
        if not row:
            row = ChatAccessRequest(
                chatbot_id=bot.id, user_id=user.id, email=user.email.lower()
            )
            db.add(row)
        elif row.status in ("DECLINED", "REVOKED"):
            row.status = "PENDING"
            row.created_at = now()
            row.reviewed_by = row.reviewed_at = row.notified_at = None
        db.commit()
    return AccessState(name=bot.name, status=row.status if row else "NONE")


def scoped(db, user):
    org_id = NamespaceResolver.workspace(db, user, "organization")
    return (
        select(ChatAccessRequest, Chatbot, User)
        .select_from(ChatAccessRequest)
        .join(Chatbot, Chatbot.id == ChatAccessRequest.chatbot_id)
        .outerjoin(User, User.id == ChatAccessRequest.user_id)
        .where(Chatbot.organization_id == org_id)
    )


def requests(db, user, status, offset, chatbot_id=None):
    query = (
        scoped(db, user)
        .where(ChatAccessRequest.status == status)
        .order_by(ChatAccessRequest.created_at.desc(), ChatAccessRequest.id)
        .limit(20)
        .offset(offset)
    )
    if chatbot_id:
        query = query.where(Chatbot.id == chatbot_id)
    return [
        AccessEntry(
            id=row.id,
            chatbot=bot.name,
            name=account.name if account else row.email,
            email=row.email,
            status=row.status,
            created_at=row.created_at,
            notified_at=row.notified_at,
        )
        for row, bot, account in db.execute(query)
    ]


def decide(db, user, key, action):
    result = db.execute(
        scoped(db, user)
        .where(ChatAccessRequest.id == key)
        .with_for_update(of=ChatAccessRequest)
    ).one_or_none()
    if not result:
        raise HTTPException(404, "Access request not found.")
    row, bot, _ = result
    if action in ("APPROVE", "RESEND") and (
        bot.configuration.get("status") != "PUBLISHED"
        or bot.configuration.get("visibility") != "ORGANIZATION"
        or not bot.public_id
    ):
        raise HTTPException(
            409, "Publish this chatbot with organization visibility first."
        )
    expected = "PENDING" if action in ("APPROVE", "DECLINE") else "APPROVED"
    if row.status != expected or (action == "RESEND" and row.notified_at):
        raise HTTPException(409, "This request changed. Refresh the list.")
    if action != "RESEND":
        row.status = {
            "APPROVE": "APPROVED",
            "DECLINE": "DECLINED",
            "REVOKE": "REVOKED",
        }[action]
        row.reviewed_by = user.id
        row.reviewed_at = now()
        row.notified_at = None
        db.commit()
        if action == "APPROVE":
            # Serialize retries with delivery after the approval is durable.
            db.refresh(row, with_for_update=True)
    if row.status == "APPROVED" and not row.notified_at:
        # Only send a link, never a credential.
        link = f"{settings.frontend_url.rstrip('/')}/chat/{bot.public_id}"
        try:
            mail.send(
                row.email,
                "Your chatbot access has been approved",
                f"You now have access to {bot.name}. Sign in with this email to open the chatbot.\n\n{link}",
            )
        except HTTPException:
            return AccessResult(status=row.status, notified=False)
        row.notified_at = now()
        db.commit()
    return AccessResult(status=row.status, notified=row.notified_at is not None)


def permissions(db, user, offset):
    org = NamespaceResolver.workspace(db, user, "organization")
    count = (
        select(func.count())
        .select_from(ChatAccessRequest)
        .where(
            ChatAccessRequest.chatbot_id == Chatbot.id,
            ChatAccessRequest.status == "APPROVED",
        )
        .scalar_subquery()
    )
    query = (
        select(Chatbot, count)
        .where(Chatbot.organization_id == org)
        .order_by(Chatbot.name, Chatbot.id)
        .offset(offset)
        .limit(20)
    )
    return [
        PermissionBot(
            id=b.id,
            name=b.name,
            visibility=b.configuration.get("visibility", "PRIVATE"),
            status=b.configuration.get("status", "DRAFT"),
            people=people,
        )
        for b, people in db.execute(query)
    ]


def grant(db, user, key, email):
    org = NamespaceResolver.workspace(db, user, "organization")
    bot = db.scalar(
        select(Chatbot)
        .where(Chatbot.id == key, Chatbot.organization_id == org)
        .with_for_update()
    )
    if not bot:
        raise HTTPException(404, "Chatbot not found.")
    if bot.configuration.get("visibility") != "ORGANIZATION":
        raise HTTPException(409, "Choose Organization visibility before adding emails.")
    row = db.scalar(
        select(ChatAccessRequest)
        .where(ChatAccessRequest.chatbot_id == bot.id, ChatAccessRequest.email == email)
        .with_for_update()
    )
    if row and row.status == "APPROVED":
        raise HTTPException(409, "This email already has access.")
    if not row:
        row = ChatAccessRequest(chatbot_id=key, email=email)
        db.add(row)
    row.status = "APPROVED"
    row.reviewed_by = user.id
    row.reviewed_at = now()
    row.notified_at = None
    db.commit()
