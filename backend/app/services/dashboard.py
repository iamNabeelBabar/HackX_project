from datetime import timedelta
from itertools import accumulate

from sqlalchemy import func, select

from app.models import Organization, User, now
from app.models.chat import ChatAccessRequest, Conversation, Message, UnansweredQuestion
from app.models.knowledge import Chatbot, Source
from app.schemas.platform import Dashboard, OrganizationDashboard, PlatformDashboard
from app.schemas.usage import ReportQuery
from app.services.usage_report import authorized, metrics


def dashboard(db, user, workspace):
    bots, logs = authorized(db, user, ReportQuery(workspace=workspace))
    ids = bots.with_only_columns(Chatbot.id)
    chats = select(Conversation.id).where(
        Conversation.chatbot_id.in_(ids), Conversation.is_test.is_(False)
    )
    statuses = select(Message.status).where(
        Message.conversation_id.in_(chats), Message.role == "user"
    )

    def count(stmt):
        return (
            stmt.order_by(None)
            .with_only_columns(func.count(), maintain_column_froms=True)
            .scalar_subquery()
        )

    resources = select(Source).where(
        Source.chatbot_id.in_(ids), Source.deleted_at.is_(None)
    )
    result = db.execute(
        select(
            count(bots),
            count(
                bots.where(
                    Chatbot.public_id.is_not(None),
                    Chatbot.configuration["status"].as_string() == "PUBLISHED",
                )
            ),
            count(chats),
            count(statuses.where(Message.status == "ANSWERED")),
            count(
                select(UnansweredQuestion).where(
                    UnansweredQuestion.conversation_id.in_(chats),
                    UnansweredQuestion.status.in_(("OPEN", "REVIEW", "INDEXING")),
                )
            ),
            count(statuses.where(Message.status == "REJECTED")),
            count(resources),
        )
    ).one()
    totals = metrics(db, logs, resources=False)
    summary = Dashboard(
        chatbots=result[0],
        active=result[1],
        conversations=result[2],
        answered=result[3],
        unanswered=result[4],
        rejected=result[5],
        knowledge=result[6],
        tokens=totals["tokens"],
        cost=totals["cost"],
    )
    if workspace == "individual":
        return summary

    today = now().replace(hour=0, minute=0, second=0, microsecond=0)
    month = today.replace(day=1)
    users = select(User.id)
    if workspace == "platform":
        fields = [
            count(users.where(User.created >= month)).label("new_users"),
            count(users.where(User.created >= month, User.kind == "individual")).label(
                "new_individuals"
            ),
            count(
                select(Organization.id).where(
                    Organization.status == "approved",
                    Organization.reviewed >= month,
                )
            ).label("new_organizations"),
        ]
    else:
        fields = [
            count(
                select(ChatAccessRequest.id).where(
                    ChatAccessRequest.chatbot_id.in_(ids),
                    ChatAccessRequest.status == "PENDING",
                )
            ).label("pending_access")
        ]
    monthly = (
        db.execute(
            select(
                *fields,
                count(bots.where(Chatbot.created_at >= month)).label("new_chatbots"),
                count(chats.where(Conversation.created_at >= month)).label(
                    "new_conversations"
                ),
                count(resources.where(Source.created_at >= month)).label(
                    "new_knowledge"
                ),
            )
        )
        .mappings()
        .one()
    )

    def daily(statement, created, days, cumulative=False):
        start = today - timedelta(days=days - 1)
        timestamp = (
            func.timezone("UTC", created)
            if db.get_bind().dialect.name == "postgresql"
            else created
        )
        day = func.date(timestamp)
        counts = {
            str(key): value
            for key, value in db.execute(
                statement.where(created >= start)
                .with_only_columns(day, func.count())
                .group_by(day)
            )
        }
        total = (
            db.scalar(select(count(statement.where(created < start))))
            if cumulative
            else 0
        )
        daily_counts = [
            counts.get(str(start.date() + timedelta(days=i)), 0) for i in range(days)
        ]
        growth = list(accumulate(daily_counts, initial=total))[1:] if cumulative else []
        return growth, daily_counts

    common = dict(**summary.model_dump(), **monthly, today=today.date())
    if workspace == "organization":
        growth, sessions = daily(chats, Conversation.created_at, 14, cumulative=True)
        return OrganizationDashboard(
            **common, conversation_growth=growth, daily_sessions=sessions[-7:]
        )
    return PlatformDashboard(
        **common,
        user_growth=daily(users, User.created, 14, cumulative=True)[0],
        daily_sessions=daily(chats, Conversation.created_at, 7)[1],
    )
