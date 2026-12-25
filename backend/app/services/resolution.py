from dataclasses import replace
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import func, or_, select

from app.core.config import settings
from app.models import User, now
from app.models.chat import ChatAccess, Conversation, Message, UnansweredQuestion
from app.models.knowledge import FAQ, Chatbot, Source
from app.prompts.chat import IMPROVE_REPLY, REVIEW
from app.schemas.knowledge import FAQInput
from app.schemas.platform import (
    Gap,
    Inbox,
    InboxItem,
    Rejection,
    ReplyCheck,
    Review,
    ReviewedAnswer,
)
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


CLOSED = ("RESOLVED", "PRIVATE", "DECLINED", "CLARIFIED")


def inbox(db, scope, closed, offset, search, order):
    q = UnansweredQuestion
    base = production(scope.chatbot_id)
    if term := search.strip().lower():
        base = base.where(
            or_(
                *(
                    func.lower(field).contains(term, autoescape=True)
                    for field in (q.question, q.standalone_query, q.edited_question)
                )
            )
        )
    done = q.status.in_(CLOSED)
    counts = dict(
        db.execute(
            base.with_only_columns(
                done, func.count(), maintain_column_froms=True
            ).group_by(done)
        ).all()
    )
    # Keep separate conversations actionable even when the question repeats.
    asked = func.count().over(partition_by=func.lower(q.question))
    stmt = (
        base.where(done == closed)
        .outerjoin(Source, q.source_id == Source.id)
        .add_columns(Source.processing_status, asked)
    )
    ordering = [asked.desc()] if order == "frequent" else []
    ordering.extend(
        [q.created_at.asc() if order == "oldest" else q.created_at.desc(), q.id]
    )
    return Inbox(
        open=counts.get(False, 0),
        resolved=counts.get(True, 0),
        items=[
            InboxItem(**describe(row, status).model_dump(), asked=count)
            for row, status, count in db.execute(
                stmt.order_by(*ordering).offset(offset).limit(20)
            )
        ],
    )


def gaps(db, scope, closed, offset):
    stmt = (
        production(scope.chatbot_id)
        .outerjoin(Source, UnansweredQuestion.source_id == Source.id)
        .add_columns(Source.processing_status)
    )
    stmt = stmt.where(UnansweredQuestion.status.in_(CLOSED) == closed)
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
            UnansweredQuestion.status.in_(("INDEXING", "RESOLVED")),
            UnansweredQuestion.chatbot_id == source.chatbot_id,
        )
        .with_for_update()
    )
    if row:
        if deleting:
            row.source_id = None
            row.status = "RESOLVED" if row.resolved_at else "OPEN"
        elif source.current_version and source.processing_status == "Ready":
            if row.resolved_at:
                # Revisions affect future answers without sending a second reply.
                # Edits made from Knowledge Base must also appear in the inbox.
                faq = db.get(FAQ, knowledge.version(db, source).id)
                row.edited_question = faq.question
                row.answer = faq.answer
                row.status = "RESOLVED"
                return None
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
            ReviewedAnswer if improve else ReplyCheck,
            IMPROVE_REPLY if improve else REVIEW,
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
    problem = None
    if not check.safe or (improve and unsafe(check.answer)):
        problem = (
            "Remove private details or content that conflicts with chatbot policies."
        )
    elif not check.relevant:
        problem = "Address the original question directly and keep the edited question on the same topic."
    elif improve and (
        not check.faithful or numbers(check.answer) != numbers(data.answer)
    ):
        problem = "The suggested rewrite changed a fact or figure. Your original answer is unchanged. Review it before sending."
    if problem:
        db.commit()
        raise HTTPException(422, problem)
    if {p.id: p.version for p in policies} != {
        p.id: p.version for p in governance.policies(db, scope)
    }:
        raise HTTPException(
            409, "Policies changed during review. Check the answer again."
        )
    return check.answer if improve else data.answer


def locked_question(db, scope, key):
    row = db.scalar(
        production(scope.chatbot_id)
        .where(UnansweredQuestion.id == key)
        .with_for_update(of=UnansweredQuestion)
    )
    if not row:
        raise HTTPException(404, "Question not found.")
    return row


def managed_question(db, scope, key):
    # Match the worker's lock order when it finalizes a publication.
    sid = db.scalar(
        production(scope.chatbot_id)
        .where(UnansweredQuestion.id == key)
        .with_only_columns(UnansweredQuestion.source_id)
    )
    source = None
    if sid:
        source = knowledge.get_source(db, scope, sid, lock=True, deleted=True)
        if source.knowledge_type != "HUMAN_APPROVED_ANSWER":
            raise HTTPException(
                409, "This question no longer links to an approved answer."
            )
    row = locked_question(db, scope, key)
    if row.source_id != sid:
        raise HTTPException(409, "This question changed. Refresh and try again.")
    return row, source


def revise(db, scope, key, data):
    row, source = managed_question(db, scope, key)
    if row.status != "RESOLVED" or not source or source.deleted_at:
        raise HTTPException(409, "Only published answers can be revised.")
    knowledge.idle(source)
    if row.edited_question == data.question and row.answer == data.answer:
        raise HTTPException(409, "Change the question or answer before saving.")
    validate(db, scope, row, Review(action="PUBLISH", **data.model_dump()))
    knowledge.save(
        db, scope, FAQInput(**data.model_dump()), source.id, approved_answer=True
    )
    row.edited_question = data.question
    row.answer = data.answer
    row.handled_by = scope.actor
    row.status = "INDEXING"
    db.commit()
    return describe(row)


def remove(db, scope, key, status):
    row, source = managed_question(db, scope, key)
    if row.status == "INDEXING" and status != "FAILED":
        raise HTTPException(409, "Wait for indexing to finish before deleting.")
    current = describe(row, source.processing_status if source else None)
    if current.status != status:
        raise HTTPException(409, "This question changed. Refresh before deleting.")
    if not row.resolved_at:
        message = db.get(Message, row.message_id)
        chat_wait.consume(message)
        message.status = "DECLINED"
    db.delete(row)
    if source and not source.deleted_at:
        knowledge.mutate(db, scope, [source], "Delete")
    else:
        db.commit()


def review(db, scope, key, data, tasks):
    row = locked_question(db, scope, key)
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
