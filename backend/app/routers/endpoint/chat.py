from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Request

from app.core.config import limiter, settings
from app.routers.dependencies import DB, Current
from app.schemas.chat import (
    ChatMessageRequest,
    ChatMessageResponse,
    ConversationSummary,
    ConversationTitle,
    Insights,
    PlaygroundRequest,
)
from app.services import conversations as service

router = APIRouter(prefix="/api/v1", tags=["Private test conversations"])
Offset = Annotated[int, Query(ge=0, le=1000000)]
Limit = Annotated[int, Query(ge=1, le=100)]
rate = f"{settings.chat_rate_per_minute}/minute"


@router.post(
    "/chatbots/{chatbot_id}/conversations",
    status_code=201,
    response_model=ConversationSummary,
)
def create(chatbot_id: UUID, db: DB, user: Current):
    return service.create(db, user, chatbot_id)


@router.get(
    "/chatbots/{chatbot_id}/conversations", response_model=list[ConversationSummary]
)
def history(
    chatbot_id: UUID, db: DB, user: Current, offset: Offset = 0, limit: Limit = 30
):
    return service.history(db, user, chatbot_id, offset, limit)


@router.get("/conversations/{key}/messages", response_model=list[ChatMessageResponse])
def messages(key: UUID, db: DB, user: Current, offset: Offset = 0, limit: Limit = 50):
    return service.messages(db, user, key, offset, limit)


@router.patch("/conversations/{key}", response_model=ConversationSummary)
def rename(key: UUID, data: ConversationTitle, db: DB, user: Current):
    return service.modify(db, user, key, "rename", data.title)


@router.delete("/conversations/{key}", status_code=204)
def remove(key: UUID, db: DB, user: Current):
    service.modify(db, user, key, "delete")


@router.delete("/conversations/{key}/messages", status_code=204)
def clear(key: UUID, db: DB, user: Current):
    service.modify(db, user, key, "clear")


@router.post("/conversations/{key}/messages", response_model=ChatMessageResponse)
@limiter.limit(rate)
def submit(
    request: Request, key: UUID, data: ChatMessageRequest, db: DB, user: Current
):
    return service.submit(db, user, key, data)


@router.post(
    "/chatbots/{chatbot_id}/playground/messages", response_model=ChatMessageResponse
)
@limiter.limit(rate)
def playground(
    request: Request, chatbot_id: UUID, data: PlaygroundRequest, db: DB, user: Current
):
    return service.submit(db, user, data.conversation_id, data, chatbot_id)


@router.get("/messages/{key}/insights")
def insights(key: UUID, db: DB, user: Current) -> Insights:
    return service.insights(db, user, key)
