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
from app.services import chat_wait, governance, knowledge, mail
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
    stmt = stmt.where(
        UnansweredQuestion.status.in_(("RESOLVED", "PRIVATE", "DECLINED", "CLARIFIED"))
        == closed
    )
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


def deliver(db, row, private, action=None):
    convo = db.get(Conversation, row.conversation_id)
    message = db.get(Message, row.message_id)
    kind = "PRIVATE_REPLY" if private else "APPROVED_REPLY"
    message.status = "ANSWERED"
    row.status = "PRIVATE" if private else "RESOLVED"
    if action == "REJECT":
        kind = "REVIEW_DECLINED"
        message.status = row.status = "DECLINED"
    elif action == "CLARIFY":
        kind = "REVIEW_CLARIFY"
        row.status = "CLARIFIED"
        message.status = "WAITING_USER"
        message.decision = message.decision | {
            "wait": chat_wait.pause(
                message.id,
                "USER",
                request=row.standalone_query,
                prompt=row.answer,
                rounds=1,
            )
        }
    db.add(
        Message(
            conversation_id=convo.id,
            request_key=uuid4(),
            role="assistant",
            content=row.answer,
            status="COMPLETE",
            response_type=kind,
        )
    )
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
            or any(
                phrase_match(text, p.definition["phrases"])
                for p in policies
                if p.definition["enforcement_action"] != "REQUIRE_HUMAN_REVIEW"
            )
        )

    if data.action == "CLARIFY":
        if not cfg.memory_turns:
            raise HTTPException(
                409, "Enable conversation memory to ask a follow-up question."
            )
        if len(data.answer) > 300 or not data.answer.endswith(("?", "؟", "？")):
            raise HTTPException(422, "Ask one question of up to 300 characters.")
    if (
        unsafe(data.question + " " + data.answer)
        or unsafe(row.standalone_query)
        or unsafe(row.question)
    ):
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
                "original": row.question,
                "resolved": row.standalone_query,
                "action": data.action,
                "answer": data.answer,
                "improve": improve,
                "rules": [
                    rule | {"action": p.definition["enforcement_action"]}
                    for rule, p in zip(rules(policies), policies, strict=True)
                ],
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
    if {p.id: p.version for p in policies} != {
        p.id: p.version for p in governance.policies(db, scope)
    }:
        raise HTTPException(
            409, "Policies changed during review. Check the answer again."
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
    if data.action == "CLARIFY":
        db.scalar(
            select(Conversation)
            .where(Conversation.id == row.conversation_id)
            .with_for_update()
        )
        if db.scalar(
            select(Message.id)
            .where(
                Message.conversation_id == row.conversation_id,
                Message.status == "WAITING_USER",
            )
            .limit(1)
        ):
            raise HTTPException(
                409, "A clarification is already pending in this conversation."
            )
    if data.action == "REJECT":
        answer = "After review, we can’t provide an answer to this question."
    else:
        answer = (
            validate(db, scope, row, data) if data.action != "SAVE" else data.answer
        )
    if data.action == "IMPROVE":
        db.commit()
        return describe(row).model_copy(
            update={"question": data.question, "answer": answer}
        )
    message = db.get(Message, row.message_id)
    if data.action != "SAVE" and "wait" in message.decision:
        resumed = chat_wait.resume(message, "REVIEW", data.action)
        if resumed["details"]["reason"] != row.reason:
            raise HTTPException(409, "This question has changed. Refresh the queue.")
        chat_wait.consume(message)
    row.answer = answer
    if data.action != "REJECT":
        row.edited_question = data.question
    row.handled_by = scope.actor
    recipient = None
    if data.action in ("PRIVATE", "CLARIFY", "REJECT"):
        recipient = deliver(db, row, True, data.action)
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
