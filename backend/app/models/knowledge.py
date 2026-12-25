from datetime import datetime
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Numeric,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models import Base, Organization, User, now


def timestamp():
    return mapped_column(DateTime(timezone=True))


class Record:
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Chatbot(Record, Base):
    __tablename__ = "chatbots"
    public_id: Mapped[UUID | None] = mapped_column(unique=True)
    configuration: Mapped[dict] = mapped_column(JSON, server_default="{}")
    assigned_user_id: Mapped[int | None] = mapped_column(ForeignKey(User.id), index=True)
    name: Mapped[str]
    owner_id: Mapped[int] = mapped_column(ForeignKey(User.id), index=True)
    organization_id: Mapped[int | None] = mapped_column(
        ForeignKey(Organization.id), index=True
    )


class Source(Record, Base):
    __tablename__ = "knowledge_sources"
    chatbot_id: Mapped[UUID] = mapped_column(ForeignKey(Chatbot.id))
    created_by: Mapped[int] = mapped_column(ForeignKey(User.id))
    updated_by: Mapped[int] = mapped_column(ForeignKey(User.id))
    namespace: Mapped[str]
    knowledge_type: Mapped[str]
    title: Mapped[str]
    processing_status: Mapped[str] = mapped_column(default="Queued")
    visibility_status: Mapped[str] = mapped_column(default="Active")
    current_version: Mapped[int] = mapped_column(default=0)
    latest_version: Mapped[int] = mapped_column(default=1)
    total_chunks: Mapped[int] = mapped_column(default=0)
    effective_from: Mapped[datetime | None] = timestamp()
    expires_at: Mapped[datetime | None] = timestamp()
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    activated_at: Mapped[datetime | None] = timestamp()
    deleted_at: Mapped[datetime | None] = timestamp()
    __table_args__ = (
        Index("ix_sources_created", "chatbot_id", "created_at"),
        Index("ix_sources_updated", "chatbot_id", "updated_at"),
        Index("ix_sources_type", "chatbot_id", "knowledge_type", "processing_status"),
        CheckConstraint("visibility_status IN ('Active','Inactive','Archived')"),
        CheckConstraint(
            "expires_at IS NULL OR effective_from IS NULL OR expires_at > effective_from"
        ),
        CheckConstraint(
            "knowledge_type IN ('DOCUMENT','MANUAL_FAQ','MANUAL_TEXT','AI_GENERATED_FAQ','HUMAN_APPROVED_ANSWER')"
        ),
    )


class Version(Record, Base):
    __tablename__ = "knowledge_versions"
    source_id: Mapped[UUID] = mapped_column(ForeignKey(Source.id))
    number: Mapped[int]
    created_by: Mapped[int] = mapped_column(ForeignKey(User.id))
    title: Mapped[str]
    content_hash: Mapped[str]
    pending_metadata: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    duplicate_key: Mapped[str] = mapped_column(index=True)
    content: Mapped[str | None]
    storage_key: Mapped[str | None]
    original_filename: Mapped[str | None]
    mime_type: Mapped[str | None]
    file_size_bytes: Mapped[int | None]
    total_pages: Mapped[int | None]
    embedding_model: Mapped[str]
    dimensions: Mapped[int]
    processing_status: Mapped[str] = mapped_column(default="Queued")
    activated_at: Mapped[datetime | None] = timestamp()
    superseded_at: Mapped[datetime | None] = timestamp()
    __table_args__ = (UniqueConstraint("source_id", "number"),)


class FAQ(Base):
    __tablename__ = "knowledge_faqs"
    version_id: Mapped[UUID] = mapped_column(ForeignKey(Version.id), primary_key=True)
    question: Mapped[str]
    answer: Mapped[str]


class Chunk(Record, Base):
    __tablename__ = "knowledge_chunks"
    version_id: Mapped[UUID] = mapped_column(ForeignKey(Version.id))
    chunk_index: Mapped[int]
    chunk_text: Mapped[str]
    chunk_hash: Mapped[str] = mapped_column(index=True)
    page_number: Mapped[int | None]
    section_title: Mapped[str | None]
    vector_id: Mapped[str] = mapped_column(unique=True)
    token_count: Mapped[int]
    pending_embedding: Mapped[bytes | None]
    deleted_at: Mapped[datetime | None] = timestamp()
    __table_args__ = (UniqueConstraint("version_id", "chunk_index"),)


class Job(Record, Base):
    __tablename__ = "knowledge_processing_jobs"
    source_id: Mapped[UUID] = mapped_column(ForeignKey(Source.id), index=True)
    version_id: Mapped[UUID] = mapped_column(ForeignKey(Version.id))
    actor_id: Mapped[int] = mapped_column(ForeignKey(User.id))
    operation: Mapped[str]
    status: Mapped[str] = mapped_column(default="Queued")
    processed_chunks: Mapped[int] = mapped_column(default=0)
    total_chunks: Mapped[int] = mapped_column(default=0)
    retry_count: Mapped[int] = mapped_column(default=0)
    error: Mapped[str | None]
    available_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    started_at: Mapped[datetime | None] = timestamp()
    completed_at: Mapped[datetime | None] = timestamp()
    __table_args__ = (
        Index("ix_jobs_pending", "completed_at", "available_at"),
        Index(
            "uq_jobs_open",
            "source_id",
            unique=True,
            postgresql_where=completed_at.is_(None),
            sqlite_where=completed_at.is_(None),
        ),
    )


class Generation(Record, Base):
    __tablename__="faq_generation_jobs"
    chatbot_id: Mapped[UUID]=mapped_column(ForeignKey(Chatbot.id))
    actor_id: Mapped[int]=mapped_column(ForeignKey(User.id))
    source_id: Mapped[UUID]=mapped_column(ForeignKey(Source.id))
    version_id: Mapped[UUID]=mapped_column(ForeignKey(Version.id))
    fingerprint: Mapped[str]=mapped_column(unique=True)
    options: Mapped[dict]=mapped_column(JSON)
    status: Mapped[str]=mapped_column(default="Extracting")
    task: Mapped[str]=mapped_column(default="estimate")
    cursor: Mapped[int]=mapped_column(default=0)
    batches: Mapped[int]=mapped_column(default=0)
    estimated_input: Mapped[int]=mapped_column(default=0)
    estimated_output: Mapped[int]=mapped_column(default=0)
    estimated_cost: Mapped[Decimal|None]=mapped_column(Numeric(24,14))
    retries: Mapped[int]=mapped_column(default=0)
    error: Mapped[str|None]
    available_at: Mapped[datetime|None]=mapped_column(DateTime(timezone=True),default=now)
    __table_args__=(Index("ix_generation_scope","chatbot_id","created_at"),Index("ix_generation_queue","available_at"),)


class Draft(Record,Base):
    __tablename__="faq_generation_drafts"
    generation_id: Mapped[UUID]=mapped_column(ForeignKey(Generation.id),index=True)
    question: Mapped[str]
    answer: Mapped[str]
    category: Mapped[str]
    evidence: Mapped[dict]=mapped_column(JSON)
    validation_status: Mapped[str]=mapped_column(default="VALIDATION_PENDING")
    details: Mapped[dict]=mapped_column(JSON,default=dict)
    validation_key: Mapped[str|None]=mapped_column(index=True)
    action: Mapped[str|None]
    approval_status: Mapped[str]=mapped_column(default="Draft")
    approved_by: Mapped[int|None]=mapped_column(ForeignKey(User.id))
    approved_at: Mapped[datetime|None]=timestamp()
    published_version_id: Mapped[UUID|None]=mapped_column(ForeignKey(Version.id),unique=True)
    updated_at: Mapped[datetime]=mapped_column(DateTime(timezone=True),default=now,onupdate=now)
    __table_args__=(CheckConstraint("approval_status IN ('Draft','Approved','Discarded')"),)


class Usage(Record, Base):
    __tablename__ = "ai_usage_logs"
    conversation_id: Mapped[UUID | None] = mapped_column(index=True)
    message_id: Mapped[UUID | None] = mapped_column(index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey(User.id))
    organization_id: Mapped[int | None] = mapped_column(ForeignKey(Organization.id))
    chatbot_id: Mapped[UUID|None] = mapped_column(ForeignKey(Chatbot.id))
    generation_id: Mapped[UUID|None] = mapped_column(ForeignKey(Generation.id),index=True)
    cached_input_tokens: Mapped[int] = mapped_column(server_default="0")
    duration_ms: Mapped[int|None]
    status: Mapped[str] = mapped_column(server_default="Succeeded")
    prices: Mapped[dict|None] = mapped_column(JSON)
    source_id: Mapped[UUID | None] = mapped_column(ForeignKey(Source.id), index=True)
    provider: Mapped[str] = mapped_column(default="OpenAI")
    model_name: Mapped[str]
    operation: Mapped[str]
    input_tokens: Mapped[int]
    output_tokens: Mapped[int] = mapped_column(default=0)
    estimated_cost_usd: Mapped[Decimal | None] = mapped_column(Numeric(24, 14))
    pricing_snapshot: Mapped[Decimal | None] = mapped_column(Numeric(14, 8))
    usage_source: Mapped[str] = mapped_column(default="estimated")
    request_identifier: Mapped[str] = mapped_column(unique=True)
    __table_args__ = (Index("ix_usage_chatbot", "chatbot_id", "created_at"),)


class Activity(Record, Base):
    __tablename__ = "knowledge_activity_logs"
    chatbot_id: Mapped[UUID] = mapped_column(ForeignKey(Chatbot.id))
    actor_id: Mapped[int] = mapped_column(ForeignKey(User.id))
    operation: Mapped[str]
    source_ids: Mapped[list] = mapped_column(JSON)
    __table_args__ = (Index("ix_activity_chatbot", "chatbot_id", "created_at"),)
