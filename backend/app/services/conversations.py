from dataclasses import replace
from threading import BoundedSemaphore
from time import monotonic
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.exc import OperationalError

from app.core.config import settings
from app.models import now
from app.models.chat import Conversation, Message, UnansweredQuestion
from app.models.knowledge import Chatbot, Chunk, Usage
from app.schemas.chat import ChatSourceCitation, Insights, RetrievedSource
from app.services import chat_wait, governance, publishing
from app.services.chat_graph import workflow
from app.services.chat_policy import Calls
from app.services.chat_retrieval import authorized
from app.services.documents import encoding
from app.services.faq_validation import digest
from app.services.usage_report import metrics

slots = BoundedSemaphore(settings.chat_concurrency)
GAPS = {
    "REQUIRE_HUMAN_REVIEW",
    "NO_KNOWLEDGE",
    "INSUFFICIENT_EVIDENCE",
    "OUTDATED_KNOWLEDGE",
    "PARTIAL_KNOWLEDGE",
    "CONFLICTING_KNOWLEDGE",
}


def participants(user, audience=None):
    if audience:
        if not audience.access:
            return False
        return (
            (Conversation.access_id == audience.access.id)
            & (Conversation.chatbot_id == audience.bot.id)
            & Conversation.is_test.is_(False)
        )
    return (Conversation.participant_id == user.id) & Conversation.is_test.is_(True)


def owned(db, user, key, lock=False, audience=None):
    query = select(Conversation).where(
        Conversation.id == key, participants(user, audience)
    )
    try:
        row = db.scalar(query.with_for_update(nowait=True) if lock else query)
    except OperationalError as exc:
        if getattr(exc.orig, "sqlstate", None) == "55P03":
            raise HTTPException(
                409, "This conversation is busy. Retry in a moment."
            ) from None
        raise
    if not row:
        raise HTTPException(404, "Conversation not found.")
    scope = audience.scope if audience else governance.access(db, user, row.chatbot_id)
    if scope.organization_id != row.organization_id:
        raise HTTPException(404, "Conversation not found.")
    return row, scope


def create(db, user, bot, audience=None, notify=False):
    scope = audience.scope if audience else governance.access(db, user, bot)
    if notify and (
        not audience or not publishing.identity(audience).notifications_available
    ):
        raise HTTPException(
            422,
            "Email notifications require a verified account and configured email delivery.",
        )
    access = publishing.authorize_turn(db, audience, create=True) if audience else None
    row = Conversation(
        chatbot_id=bot,
        participant_id=user.id if user else None,
        is_test=audience is None,
        access_id=access.id if access else None,
        notify=notify,
        organization_id=scope.organization_id,
        title="New conversation",
    )
    db.add(row)
    db.commit()
    return row


def history(db, user, bot, offset, limit, audience=None):
    scope = audience.scope if audience else governance.access(db, user, bot)
    return db.scalars(
        select(Conversation)
        .where(
            Conversation.chatbot_id == bot,
            participants(user, audience),
            Conversation.organization_id == scope.organization_id,
        )
        .order_by(Conversation.updated_at.desc(), Conversation.id)
        .offset(offset)
        .limit(limit)
    ).all()


def messages(db, user, key, offset, limit, audience=None):
    owned(db, user, key, audience=audience)
    items = db.scalars(
        select(Message)
        .where(Message.conversation_id == key)
        .order_by(Message.created_at.desc(), Message.id.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    return items[::-1]


def insights(db, user, key):
    row = db.get(Message, key)
    if not row or row.role != "assistant":
        raise HTTPException(404, "Response not found.")
    owned(db, user, row.conversation_id)
    return Insights.model_validate(row.insights)


def modify(db, user, key, action, title=None):
    row, _ = owned(db, user, key, True)
    if action == "rename":
        row.title = title
    else:
        db.execute(
            delete(UnansweredQuestion).where(UnansweredQuestion.conversation_id == key)
        )
        db.execute(delete(Message).where(Message.conversation_id == key))
        if action == "delete":
            db.delete(row)
    row.updated_at = now()
    db.commit()
    return row


def context(db, key, turns):
    if not turns:
        return []
    prior = db.scalars(
        select(Message.content)
        .where(
            Message.conversation_id == key,
            Message.role == "user",
            Message.status.in_(("ANSWERED", "CONTEXT")),
        )
        .order_by(Message.created_at.desc())
        .limit(turns + 3)
    )
    # Older questions contribute just a short extract. No assistant output becomes evidence.
    left = 1200
    result = []
    for index, question in enumerate(prior):
        ids = encoding().encode_ordinary(question)[
            : min(left, 300 if index < turns else 48)
        ]
        result.append(encoding().decode(ids))
        left -= len(ids)
        if not left:
            break
    return result[::-1]


def submit(db, user, key, data, bot=None, audience=None):
    row, scope = owned(db, user, key, True, audience)
    if bot and bot != row.chatbot_id:
        raise HTTPException(404, "Conversation not found.")
    cfg = governance.configuration(db.get(Chatbot, row.chatbot_id))
    if cfg.status in ("PAUSED", "ARCHIVED"):
        raise HTTPException(409, "This chatbot is paused or archived.")
    policies = governance.policies(db, scope)
    previous = {
        m.role: m
        for m in db.scalars(
            select(Message).where(
                Message.conversation_id == key,
                Message.request_key == data.idempotency_key,
            )
        )
    }
    if previous:
        if previous["user"].content != data.content:
            raise HTTPException(409, "This message key has already been used.")
        answer = previous["assistant"]
        sources = {p["chunk_id"] for p in answer.insights["sources"]}
        eligible = (
            authorized(scope, cfg, None)
            .where(Chunk.id.in_([UUID(k) for k in sources]))
            .with_only_columns(Chunk.id)
        )
        if (
            answer.decision["applicable"] != {str(p.id): p.version for p in policies}
            or answer.decision.get("configuration") != digest(cfg.model_dump())
            or (sources and {str(k) for k in db.scalars(eligible)} != sources)
        ):
            raise HTTPException(
                409, "The chatbot or evidence changed. Send a new message."
            )
        return answer
    if audience:
        publishing.authorize_turn(db, audience)
    if not slots.acquire(blocking=False):
        raise HTTPException(429, "Chat capacity reached. Try again shortly.")
    try:
        return run_turn(
            db,
            user,
            row,
            replace(scope, conversation_id=key, message_id=uuid4()),
            cfg,
            policies,
            data,
            audience,
        )
    finally:
        slots.release()


def run_turn(db, user, row, scope, cfg, policies, data, audience=None):
    started = monotonic()
    waiting = db.scalar(
        select(Message)
        .where(
            Message.conversation_id == row.id,
            Message.status == "WAITING_USER",
            Message.role == "user",
        )
        .order_by(Message.created_at.desc())
        .limit(1)
    )
    resumed = chat_wait.resume(waiting, "USER", data.content) if waiting else None
    state = workflow.invoke(
        {
            "calls": Calls(db, scope),
            "production": audience is not None,
            "cfg": cfg,
            "policies": policies,
            "question": resumed["reply"] if resumed else data.content,
            "context": context(db, row.id, cfg.memory_turns),
            "pending": resumed["details"] if resumed and cfg.memory_turns else None,
        },
        {"recursion_limit": 16},
    )
    # Reauthorize before release. A concurrent edit invalidates the in-flight answer.
    if audience:
        publishing.resolve(db, audience.public_id, user)
    else:
        governance.access(db, user, row.chatbot_id)
    versions = {str(p.id): p.version for p in policies}
    current = governance.policies(db, scope)
    ids = [item.vector_id for item in state.get("items", [])]
    if (
        governance.configuration(db.get(Chatbot, row.chatbot_id)) != cfg
        or versions != {str(p.id): p.version for p in current}
        or (ids and set(db.scalars(authorized(scope, cfg, ids))) != set(ids))
    ):
        state = {
            "kind": "STALE",
            "response": "Settings or sources changed. Please ask again.",
        }
    decision = (
        state["decision"].model_dump(mode="json")
        if "decision" in state
        else {"applicable": versions, "action": "UNAVAILABLE"}
    )
    if audience:
        publishing.record_decision(audience, state, cfg, decision, data.content)
    decision["configuration"] = digest(cfg.model_dump())
    fallback = state.get("fallback")
    reason = fallback.reason if fallback else None
    classification = state.get("classification")
    if waiting and state["kind"] != "STALE" and reason != "PROVIDER_UNAVAILABLE":
        chat_wait.consume(waiting)
        waiting.status = "CONTEXT" if state.get("pending") else "RECEIVED"
    totals = metrics(
        db, select(Usage).where(Usage.message_id == scope.message_id), resources=False
    )
    report = Insights(
        intent=classification.intent if classification else None,
        categories=classification.categories if classification else [],
        rewritten=state.get("rewritten", False),
        retrieval_attempts=state.get("retrieval_attempts", 0),
        policy_decision=decision["action"],
        sources=[
            RetrievedSource(
                **item.model_dump(include=set(RetrievedSource.model_fields))
            )
            for item in state.get("items", [])
        ],
        evidence_status=state["evidence"].status if "evidence" in state else None,
        validation="PASSED"
        if state.get("validated")
        else "FAILED"
        if reason == "VALIDATION_FAILED"
        else "NOT_RUN",
        latency_ms=round((monotonic() - started) * 1000),
        fallback_reason=reason,
        validation_issue=state.get("validation_issue")
        if reason == "VALIDATION_FAILED"
        else None,
        **{
            key: totals[key]
            for key in (
                "cost",
                "input_tokens",
                "output_tokens",
                "embedding_tokens",
                "requests",
            )
        },
    )
    common = {
        "conversation_id": row.id,
        "request_key": data.idempotency_key,
        "decision": decision,
    }
    question = Message(
        **common,
        id=scope.message_id,
        role="user",
        content=data.content,
        response_type="QUESTION",
        status="WAITING_USER"
        if state["kind"] == "CLARIFY" and cfg.memory_turns
        else "REVIEW"
        if reason == "REQUIRE_HUMAN_REVIEW"
        else "REJECTED"
        if "qualifying" in decision
        else "ANSWERED"
        if state["kind"] == "ANSWER"
        else "CONTEXT"
        if reason in GAPS
        else "RECEIVED",
        created_at=now(),
    )
    if question.status == "WAITING_USER":
        question.decision = decision | {
            "wait": chat_wait.pause(
                question.id,
                "USER",
                prompt=state["response"],
                request=classification.standalone_query,
                rounds=state["rounds"] + 1,
            )
        }
    elif reason in GAPS and audience:
        question.decision = decision | {
            "wait": chat_wait.pause(question.id, "REVIEW", reason=reason)
        }
    db.add(question)
    db.flush()
    answer = Message(
        **common,
        role="assistant",
        content=state["response"],
        response_type=state["kind"],
        status="FAILED"
        if reason in ("PROVIDER_UNAVAILABLE", "VALIDATION_FAILED")
        or state["kind"] == "STALE"
        else "COMPLETE",
        insights=report.model_dump(mode="json"),
        citations=[
            p.model_dump(mode="json", include=set(ChatSourceCitation.model_fields))
            for p in state.get("cited", [])
            if cfg.show_citations
        ],
    )
    db.add(answer)
    if reason in GAPS:
        db.add(
            UnansweredQuestion(
                chatbot_id=row.chatbot_id,
                organization_id=row.organization_id,
                conversation_id=row.id,
                message_id=question.id,
                question=data.content,
                standalone_query=classification.standalone_query,
                reason=reason,
                knowledge=[p.model_dump(mode="json") for p in report.sources],
                status="REVIEW"
                if reason in ("CONFLICTING_KNOWLEDGE", "REQUIRE_HUMAN_REVIEW")
                else "OPEN",
            )
        )
    if audience and row.title == "New conversation":
        row.title = " ".join(data.content.split())[:80]
    row.updated_at = now()
    db.commit()
    return answer
