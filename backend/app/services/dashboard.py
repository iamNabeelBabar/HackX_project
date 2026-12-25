from sqlalchemy import func, select

from app.models.chat import Conversation, Message, UnansweredQuestion
from app.models.knowledge import Chatbot, Source
from app.schemas.platform import Dashboard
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
            count(
                select(Source).where(
                    Source.chatbot_id.in_(ids), Source.deleted_at.is_(None)
                )
            ),
        )
    ).one()
    totals = metrics(db, logs, resources=False)
    return Dashboard(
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
