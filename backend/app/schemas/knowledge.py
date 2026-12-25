import re
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import (
    AfterValidator,
    AliasPath,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    model_validator,
)

from app.core.config import settings


def plain(value: str):
    if re.search(r"<\s*[/!a-zA-Z]|[\x00-\x08\x0b-\x1f]", value):
        raise ValueError("Enter plain text without HTML or control characters.")
    return value


Title = Annotated[str, Field(min_length=1, max_length=200), AfterValidator(plain)]
Kind = Literal["DOCUMENT", "MANUAL_FAQ", "AI_GENERATED_FAQ", "MANUAL_TEXT"]
Visibility = Literal["Active", "Inactive", "Archived"]
Stage = Literal[
    "Pending",
    "Queued",
    "Processing",
    "Extracting",
    "Chunking",
    "Embedding",
    "Indexing",
    "Ready",
    "Failed",
    "Deleting",
    "Deleted",
]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class BotInput(Input):
    name: Annotated[str, Field(min_length=1, max_length=120), AfterValidator(plain)]
    workspace: Literal["individual", "organization"] = "individual"


class BotOut(BaseModel):
    id: UUID
    name: str


class BotSummary(BotOut):
    status: str = Field("DRAFT", validation_alias=AliasPath("configuration", "status"))


class Validity(Input):
    effective_from: AwareDatetime | None = None
    expires_at: AwareDatetime | None = None

    @model_validator(mode="after")
    def ordered(self):
        if (
            self.effective_from
            and self.expires_at
            and self.effective_from >= self.expires_at
        ):
            raise ValueError("Expiration must follow the effective date.")
        return self


class Entry(Validity):
    visibility_status: Visibility = "Active"


class DocumentInput(Entry):
    title: Title | None = None


class QuestionInput(Input):
    question: Annotated[
        str,
        Field(min_length=1, max_length=settings.faq_question_limit),
        AfterValidator(plain),
    ]


class AnswerInput(QuestionInput):
    answer: Annotated[
        str,
        Field(min_length=1, max_length=settings.faq_answer_limit),
        AfterValidator(plain),
    ]


class FAQInput(AnswerInput, Entry):
    pass


class TextInput(Entry):
    title: Title
    content: Annotated[
        str, Field(min_length=1, max_length=200000), AfterValidator(plain)
    ]


class Filters(Input):
    q: str = Field("", max_length=160)
    knowledge_type: Kind | None = None
    status: Stage | None = None
    visibility: Literal["Active", "Inactive", "Archived", "Expired"] | None = None
    date_field: Literal[
        "created_at",
        "updated_at",
        "effective_from",
        "expires_at",
        "activated_at",
        "deleted_at",
    ] = "created_at"
    start: date | None = None
    end: date | None = None
    timezone: str = Field("UTC", max_length=80)

    @model_validator(mode="after")
    def dates(self):
        try:
            ZoneInfo(self.timezone)
        except (ValueError, ZoneInfoNotFoundError):
            raise ValueError("Unknown time zone.") from None
        if self.start and self.end and self.end < self.start:
            raise ValueError("End date must be on or after start date.")
        if (self.start and self.start.year < 2) or (self.end and self.end.year >= 9999):
            raise ValueError("Date out of range.")
        return self


class Listing(Filters):
    page: int = Field(1, ge=1, le=100000)
    size: int = Field(15, ge=1, le=100)
    sort: Literal["created_at", "updated_at", "title", "total_chunks"] = "created_at"
    direction: Literal["asc", "desc"] = "desc"


class Selection(Input):
    filters: Filters
    ids: list[UUID] | None = Field(None, min_length=1, max_length=1000)


class Confirm(Selection):
    preview: str = Field(max_length=512)
    confirm: Literal[True]


class ChangeStatus(Input):
    visibility_status: Visibility


class BulkStatus(Selection, ChangeStatus):
    pass


class BulkValidity(Selection, Validity):
    effective_from: AwareDatetime | None
    expires_at: AwareDatetime | None


class Totals(BaseModel):
    tokens: int
    cost: Decimal | None


class Summary(Totals):
    ai_tokens:int
    ai_cost:Decimal|None
    ai_requests:int
    documents: int
    faqs: int
    texts: int
    chunks: int
    pending: int
    max_mb: int = settings.knowledge_max_upload_size_mb
    question_limit: int = settings.faq_question_limit
    answer_limit: int = settings.faq_answer_limit


class Preview(BaseModel):
    documents: int
    faqs: int
    texts: int
    chunks: int
    count: int
    preview: str


class Changed(BaseModel):
    affected: int


# PostgreSQL returns aware timestamps. SQLite test sessions strip the UTC offset.
Timestamp = Annotated[
    datetime,
    AfterValidator(
        lambda dt: dt.astimezone(UTC) if dt.tzinfo else dt.replace(tzinfo=UTC)
    ),
]


class SourceOut(BaseModel):
    id: UUID
    title: str
    knowledge_type: str
    processing_status: Stage
    visibility_status: str
    current_version: int
    latest_version: int
    total_chunks: int
    created_at: Timestamp
    updated_at: Timestamp
    activated_at: Timestamp | None
    deleted_at: Timestamp | None
    effective_from: Timestamp | None
    expires_at: Timestamp | None
    job_id: UUID | None = None
    warning: str | None = None


class Detail(SourceOut, Totals):
    question: str | None
    answer: str | None
    content: str | None
    original_filename: str | None
    file_size_bytes: int | None
    total_pages: int | None
    stored_visibility: str


class VersionOut(BaseModel):
    id: UUID
    number: int
    title: str
    processing_status: Stage
    created_at: Timestamp
    activated_at: Timestamp | None
    superseded_at: Timestamp | None


class JobOut(BaseModel):
    id: UUID
    source_id: UUID
    version_id: UUID
    operation: str
    status: Stage
    total_chunks: int
    processed_chunks: int
    retry_count: int
    error: str | None
    created_at: Timestamp
    completed_at: Timestamp | None
    title: str
    deleted: bool


class ActivityOut(BaseModel):
    id: UUID
    actor_id: int
    operation: str
    source_ids: list[UUID]
    created_at: Timestamp


class UsageOut(BaseModel):
    cached_input_tokens:int
    status:str
    duration_ms:int|None
    source_id: UUID | None
    operation: str
    model_name: str
    input_tokens: int
    output_tokens: int
    estimated_cost_usd: Decimal | None
    usage_source: str
    created_at: Timestamp


class Page[T](BaseModel):
    items: list[T]
    total: int
