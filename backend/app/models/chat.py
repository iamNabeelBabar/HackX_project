from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models import Base, Organization, User, now
from app.models.knowledge import Chatbot, Record, timestamp


class Policy(Record, Base):
    __tablename__ = "chat_policies"
    level: Mapped[str]
    organization_id: Mapped[int | None] = mapped_column(
        ForeignKey(Organization.id), index=True
    )
    chatbot_id: Mapped[UUID | None] = mapped_column(ForeignKey(Chatbot.id), index=True)
    definition: Mapped[dict] = mapped_column(JSON)
    enabled: Mapped[bool]
    version: Mapped[int] = mapped_column(default=1)
    created_by: Mapped[int] = mapped_column(ForeignKey(User.id))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    deleted_at: Mapped[datetime | None] = timestamp()
    __table_args__ = (
        CheckConstraint("level IN ('PLATFORM','ORGANIZATION','OWNER')"),
        CheckConstraint("level != 'ORGANIZATION' OR organization_id IS NOT NULL"),
        CheckConstraint("level != 'OWNER' OR chatbot_id IS NOT NULL"),
    )


class PolicyChange(Record, Base):
    __tablename__ = "chat_policy_changes"
    policy_id: Mapped[UUID] = mapped_column(ForeignKey(Policy.id))
    actor: Mapped[int] = mapped_column(ForeignKey(User.id))
    version: Mapped[int]
    snapshot: Mapped[dict] = mapped_column(JSON)
    __table_args__ = (UniqueConstraint("policy_id", "version"),)


class ChatAccess(Record, Base):
    __tablename__ = "chat_access"
    chatbot_id: Mapped[UUID] = mapped_column(ForeignKey(Chatbot.id))
    subject: Mapped[str]
    warnings: Mapped[int] = mapped_column(default=0)
    suspended_until: Mapped[datetime | None] = timestamp()
    restored_by: Mapped[int | None] = mapped_column(ForeignKey(User.id))
    restored_at: Mapped[datetime | None] = timestamp()
    __table_args__ = (
        UniqueConstraint("chatbot_id", "subject", name="uq_chat_access_subject"),
    )


class Conversation(Record, Base):
    __tablename__ = "chat_conversations"
    chatbot_id: Mapped[UUID] = mapped_column(ForeignKey(Chatbot.id))
    participant_id: Mapped[int | None] = mapped_column(ForeignKey(User.id))
    access_id: Mapped[UUID | None] = mapped_column(
        ForeignKey(ChatAccess.id, name="fk_conversation_access"), index=True
    )
    notify: Mapped[bool] = mapped_column(server_default="0")
    organization_id: Mapped[int | None] = mapped_column(ForeignKey(Organization.id))
    title: Mapped[str]
    is_test: Mapped[bool] = mapped_column(default=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    __table_args__ = (
        Index("ix_chat_participant", "participant_id", "chatbot_id", "updated_at"),
    )


class Message(Record, Base):
    __tablename__ = "chat_messages"
    conversation_id: Mapped[UUID] = mapped_column(
        ForeignKey(Conversation.id, ondelete="CASCADE")
    )
    request_key: Mapped[UUID]
    role: Mapped[str]
    content: Mapped[str]
    status: Mapped[str]
    response_type: Mapped[str]
    citations: Mapped[list] = mapped_column(JSON, default=list)
    decision: Mapped[dict] = mapped_column(JSON, default=dict)
    insights: Mapped[dict] = mapped_column(JSON, default=dict)
    __table_args__ = (
        UniqueConstraint("conversation_id", "request_key", "role"),
        Index("ix_chat_history", "conversation_id", "created_at"),
        CheckConstraint("role IN ('user','assistant')"),
    )


class UnansweredQuestion(Record, Base):
    __tablename__ = "unanswered_questions"
    chatbot_id: Mapped[UUID] = mapped_column(ForeignKey(Chatbot.id))
    organization_id: Mapped[int | None] = mapped_column(ForeignKey(Organization.id))
    conversation_id: Mapped[UUID] = mapped_column(
        ForeignKey(Conversation.id, ondelete="CASCADE")
    )
    message_id: Mapped[UUID] = mapped_column(
        ForeignKey(Message.id, ondelete="CASCADE"), unique=True
    )
    edited_question: Mapped[str | None]
    answer: Mapped[str | None]
    handled_by: Mapped[int | None] = mapped_column(
        ForeignKey(User.id, name="fk_gap_handler")
    )
    source_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("shadowbyte.knowledge_sources.id", name="fk_gap_source"), index=True
    )
    resolved_at: Mapped[datetime | None] = timestamp()
    question: Mapped[str]
    standalone_query: Mapped[str]
    reason: Mapped[str]
    knowledge: Mapped[list] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(default="OPEN")
    __table_args__ = (Index("ix_chat_gap", "chatbot_id", "status", "created_at"),)


class ChatAccessRequest(Record, Base):
    __tablename__ = "chat_access_requests"
    chatbot_id: Mapped[UUID] = mapped_column(ForeignKey(Chatbot.id))
    user_id: Mapped[int | None] = mapped_column(ForeignKey(User.id))
    email: Mapped[str]
    status: Mapped[str] = mapped_column(default="PENDING")
    reviewed_by: Mapped[int | None] = mapped_column(ForeignKey(User.id))
    reviewed_at: Mapped[datetime | None] = timestamp()
    notified_at: Mapped[datetime | None] = timestamp()
    __table_args__ = (
        UniqueConstraint("chatbot_id", "user_id", name="uq_chat_permission"),
        UniqueConstraint("chatbot_id", "email", name="uq_chat_email"),
        CheckConstraint("status IN ('PENDING','APPROVED','DECLINED','REVOKED')"),
        Index("ix_chat_access_queue", "chatbot_id", "status", "created_at"),
    )
