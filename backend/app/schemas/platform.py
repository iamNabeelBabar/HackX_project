from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import Field, StrictBool

from app.schemas.governance import Strict
from app.schemas.knowledge import AnswerInput, QuestionInput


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
    action: Literal["SAVE", "IMPROVE", "PRIVATE", "PUBLISH", "CLARIFY"]


class QuestionDraft(QuestionInput):
    action: Literal["SAVE"]
    answer: Literal[""] = ""


class DeclineReview(Strict):
    action: Literal["REJECT"]


class ReplyCheck(Strict):
    safe: StrictBool
    relevant: StrictBool


class ReviewedAnswer(ReplyCheck):
    answer: str = Field(min_length=1, max_length=4000)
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


class InboxItem(Gap):
    asked: int


class Inbox(Strict):
    items: list[InboxItem]
    open: int
    resolved: int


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


class WorkspaceDashboard(Dashboard):
    today: date
    daily_sessions: list[int]
    new_chatbots: int
    new_conversations: int
    new_knowledge: int


class OrganizationDashboard(WorkspaceDashboard):
    conversation_growth: list[int]
    pending_access: int


class PlatformDashboard(WorkspaceDashboard):
    user_growth: list[int]
    new_users: int
    new_individuals: int
    new_organizations: int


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
