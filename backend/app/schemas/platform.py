from datetime import datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import Field, StrictBool

from app.schemas.governance import Strict
from app.schemas.knowledge import AnswerInput


class Publication(Strict):
    public_id: UUID | None
    status: str
    visibility: str


class SharedBot(Strict):
    name: str
    avatar: str
    welcome_message: str
    starters: list[str]
    authenticated: bool
    notifications_available: bool
    email_enabled: bool
    warnings: int
    suspended_until: datetime | None


class Preferences(Strict):
    notify: StrictBool = False


class Review(AnswerInput):
    action: Literal["SAVE", "IMPROVE", "PRIVATE", "PUBLISH"]


class ReviewedAnswer(Strict):
    answer: str = Field(min_length=1, max_length=4000)
    safe: StrictBool
    relevant: StrictBool
    faithful: StrictBool


class Gap(Strict):
    id: UUID
    original: str
    question: str
    answer: str
    reason: str
    status: str
    created_at: datetime
    source_id: UUID | None


class Rejection(Strict):
    id: UUID
    question: str
    reason: str
    created_at: datetime
    warnings: int
    qualifying: bool
    suspended_until: datetime | None
    access_id: UUID


class Dashboard(Strict):
    chatbots: int
    active: int
    conversations: int
    answered: int
    unanswered: int
    rejected: int
    knowledge: int
    tokens: int
    cost: Decimal | None


RequestStatus = Literal["PENDING", "APPROVED", "DECLINED", "REVOKED"]


class AccessState(Strict):
    name: str
    status: RequestStatus | Literal["NONE"]


class AccessEntry(Strict):
    id: UUID
    chatbot: str
    name: str
    email: str
    status: RequestStatus
    created_at: datetime
    notified_at: datetime | None


class AccessDecision(Strict):
    action: Literal["APPROVE", "DECLINE", "REVOKE", "RESEND"]


class AccessResult(Strict):
    status: RequestStatus
    notified: bool


class PermissionBot(Strict):
    id: UUID
    name: str
    status: str
    visibility: str
    people: int
