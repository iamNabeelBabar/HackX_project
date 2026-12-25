from dataclasses import replace
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import select

from app.core.config import settings
from app.models import User, now
from app.models.chat import ChatAccess, Conversation, Message, UnansweredQuestion
from app.models.knowledge import Chatbot, Source
from app.prompts.chat import REVIEW
from app.schemas.knowledge import FAQInput
from app.schemas.platform import Gap, Rejection, ReviewedAnswer
from app.services import governance, knowledge, mail
from app.services.chat_graph import numbers
from app.services.chat_policy import Calls, ProviderFailure, flags, phrase_match, rules
from app.services.faq_validation import restricted
from app.services.publishing import suspended


def describe(row, source_status=None):
    return Gap(
        id=row.id,
        original=row.question,
        question=row.edited_question or row.standalone_query,
        answer=row.answer or "",
        reason=row.reason,
        status="FAILED"
        if row.status == "INDEXING" and source_status == "Failed"
        else row.status,
        source_id=row.source_id,
        created_at=row.created_at,
    )


def production(bot):
    return (
        select(UnansweredQuestion)
        .join(Conversation)
        .where(
            UnansweredQuestion.chatbot_id == bot,
            Conversation.chatbot_id == bot,
            Conversation.is_test.is_(False),
        )
    )


def gaps(db, scope, closed, offset):
    stmt = (
        production(scope.chatbot_id)
        .outerjoin(Source, UnansweredQuestion.source_id == Source.id)
        .add_columns(Source.processing_status)
    )
    stmt = stmt.where(UnansweredQuestion.status.in_(("RESOLVED", "PRIVATE")) == closed)
    return [
        describe(row, status)
        for row, status in db.execute(
            stmt.order_by(UnansweredQuestion.created_at.desc(), UnansweredQuestion.id)
            .offset(offset)
            .limit(20)
        )
    ]


def notify(address, public_id, conversation_id):
    link = f"{settings.frontend_url.rstrip('/')}/chat/{public_id}#{conversation_id}"
    mail.notify(
        address,
        "A reply is available in ShadowByte AI",
        f"An administrator replied to your question. Sign in to view the conversation at {link}",
    )


def deliver(db, row, private):
    convo = db.get(Conversation, row.conversation_id)
    db.add(
        Message(
            conversation_id=convo.id,
            request_key=uuid4(),
            role="assistant",
            content=row.answer,
            status="COMPLETE",
            response_type="PRIVATE_REPLY" if private else "APPROVED_REPLY",
        )
    )
    db.get(Message, row.message_id).status = "ANSWERED"
    row.status = "PRIVATE" if private else "RESOLVED"
    row.resolved_at = convo.updated_at = now()
    if convo.notify and convo.participant_id:
        user = db.get(User, convo.participant_id)
        return user.email, db.get(Chatbot, row.chatbot_id).public_id, convo.id


def indexed(db, source, deleting):
    row = db.scalar(
        select(UnansweredQuestion)
        .where(
            UnansweredQuestion.source_id == source.id,
            UnansweredQuestion.status == "INDEXING",
            UnansweredQuestion.chatbot_id == source.chatbot_id,
        )
        .with_for_update()
    )
    if row:
        if deleting:
            row.source_id = None
            row.status = "OPEN"
        elif source.current_version and source.processing_status == "Ready":
            return deliver(db, row, False)


def validate(db, scope, row, data):
    policies = governance.policies(db, scope)
    cfg = governance.configuration(db.get(Chatbot, scope.chatbot_id))
    if data.action == "PUBLISH" and "HUMAN_APPROVED_ANSWER" not in cfg.knowledge_types:
        raise HTTPException(
            409, "Enable approved answers in the chatbot retrieval settings first."
        )

    def unsafe(text):
        return (
            restricted(text)
            or bool(flags(text))
            or phrase_match(text, cfg.restricted_topics)
            or any(phrase_match(text, p.definition["phrases"]) for p in policies)
        )

    if unsafe(data.question + " " + data.answer):
        raise HTTPException(
            422, "Remove sensitive or restricted material before continuing."
        )
    calls = Calls(
        db,
        replace(scope, conversation_id=row.conversation_id, message_id=row.message_id),
    )
    improve = data.action == "IMPROVE"
    try:
        check = calls.ask(
            "REPLY_IMPROVEMENT" if improve else "REPLY_VALIDATION",
            ReviewedAnswer,
            REVIEW,
            {
                "question": data.question,
                "answer": data.answer,
                "improve": improve,
                "rules": rules(policies),
                "allowed_topics": cfg.allowed_topics,
                "restricted_topics": cfg.restricted_topics,
            },
            2000,
        )
    except ProviderFailure:
        db.commit()  # Record the failed provider attempt without changing the question.
        raise HTTPException(
            503, "Answer checks are unavailable. Your answer was not sent."
        ) from None
    if (
        not check.safe
        or not check.relevant
        or not check.faithful
        or (
            improve
            and (numbers(check.answer) != numbers(data.answer) or unsafe(check.answer))
        )
    ):
        db.commit()
        raise HTTPException(
            422, "Revise this answer for accuracy, relevance or policy compliance."
        )
    return check.answer if improve else data.answer


def review(db, scope, key, data, tasks):
    row = db.scalar(
        production(scope.chatbot_id)
        .where(UnansweredQuestion.id == key)
        .with_for_update(of=UnansweredQuestion)
    )
    if not row:
        raise HTTPException(404, "Question not found.")
    if row.status not in ("OPEN", "REVIEW"):
        raise HTTPException(
            409, "This question was already handled. Refresh the queue."
        )
    answer = validate(db, scope, row, data) if data.action != "SAVE" else data.answer
    if data.action == "IMPROVE":
        db.commit()
        return describe(row).model_copy(
            update={"question": data.question, "answer": answer}
        )
    row.answer = answer
    row.edited_question = data.question
    row.handled_by = scope.actor
    recipient = None
    if data.action == "PRIVATE":
        recipient = deliver(db, row, True)
    elif data.action == "PUBLISH":
        source = knowledge.save(
            db,
            scope,
            FAQInput(question=data.question, answer=answer),
            approved_answer=True,
        )
        row.source_id = source.id
        row.status = "INDEXING"
    db.commit()
    if recipient:
        tasks.add_task(notify, *recipient)
    return describe(row)


def rejected(db, scope, offset):
    stmt = (
        select(Message, ChatAccess)
        .select_from(Message)
        .join(Conversation)
        .join(ChatAccess)
        .where(
            Conversation.chatbot_id == scope.chatbot_id,
            ChatAccess.chatbot_id == scope.chatbot_id,
            Conversation.is_test.is_(False),
            Message.role == "user",
            Message.status == "REJECTED",
        )
        .order_by(Message.created_at.desc(), Message.id)
        .offset(offset)
        .limit(20)
    )
    return [
        Rejection(
            id=m.id,
            question=m.content,
            reason=m.decision["reason"],
            created_at=m.created_at,
            warnings=a.warnings if not a.suspended_until or suspended(a) else 0,
            qualifying=m.decision["qualifying"],
            suspended_until=suspended(a),
            access_id=a.id,
        )
        for m, a in db.execute(stmt)
    ]


def restore(db, scope, key):
    access = db.scalar(
        select(ChatAccess)
        .where(ChatAccess.id == key, ChatAccess.chatbot_id == scope.chatbot_id)
        .with_for_update()
    )
    if not access:
        raise HTTPException(404, "Access record not found.")
    access.warnings = 0
    access.suspended_until = None
    access.restored_at = now()
    access.restored_by = scope.actor
    db.commit()
