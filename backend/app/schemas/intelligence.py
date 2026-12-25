from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

from app.core.config import settings
from app.schemas.knowledge import FAQInput, Input, Timestamp, plain


class StrictOutput(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
        strict=True,
        revalidate_instances="always",
    )


class Candidate(StrictOutput):
    question: str
    answer: str
    category: str
    source_chunk_ids: list[str]
    source_quote: str
    page_number: int | None

    @model_validator(mode="after")
    def bounded(self):
        FAQInput(question=self.question, answer=self.answer)
        if not (
            1 <= len(self.category) <= 80
            and 5 <= len(self.source_quote) <= 1600
            and 1 <= len(self.source_chunk_ids) <= 4
        ):
            raise ValueError("Invalid evidence or category.")
        plain(self.category)
        if len(set(self.source_chunk_ids)) != len(self.source_chunk_ids) or any(
            str(UUID(key)) != key for key in self.source_chunk_ids
        ):
            raise ValueError("Invalid chunk references.")
        if self.page_number is not None and not 1 <= self.page_number <= 2_147_483_647:
            raise ValueError("Invalid page.")
        return self


class Generated(StrictOutput):
    faqs: list[Candidate]

    @field_validator("faqs")
    @classmethod
    def limit(cls, faqs):
        if len(faqs) > 20:
            raise ValueError("Too many suggestions.")
        return faqs


class Verdict(StrictOutput):
    relevant: bool
    complete: bool
    supported: bool
    ambiguous: bool
    restricted: bool
    sensitive: bool
    comparison: Literal["NONE", "CONFLICT", "DUPLICATE"]
    related_source_id: str | None
    reason: str

    @model_validator(mode="after")
    def comparison_reference(self):
        key = self.related_source_id
        if (self.comparison == "NONE") != (key is None) or (
            key is not None and str(UUID(key)) != key
        ):
            raise ValueError("Invalid comparison reference.")
        return self

    @field_validator("reason")
    @classmethod
    def safe(cls, value):
        if not 1 <= len(value) <= 500:
            raise ValueError("Provide a short reason.")
        return plain(value)


class Estimate(Input):
    source_id: UUID
    count: Literal["Auto", 5, 10, 15, 20] = "Auto"
    audience: Annotated[str, Field(max_length=160), AfterValidator(plain)] = ""
    style: Literal["Concise", "Detailed", "Professional"] = "Concise"
    instructions: Annotated[str, Field(max_length=600), AfterValidator(plain)] = ""

    @model_validator(mode="after")
    def limits(self):
        if self.count != "Auto" and self.count > settings.faq_max_per_job:
            raise ValueError("Requested count exceeds the configured FAQ limit.")
        return self


class Start(Input):
    job_id: UUID


class Edit(Input):
    question: str
    answer: str
    category: Annotated[str, Field(min_length=1, max_length=80), AfterValidator(plain)]

    @model_validator(mode="after")
    def bounded(self):
        FAQInput(question=self.question, answer=self.answer)
        return self


class Improve(Input):
    action: Literal[
        "Improve question",
        "Improve answer",
        "Make concise",
        "Make professional",
        "Correct grammar",
    ]


class Choices(Input):
    ids: list[UUID] = Field(min_length=1, max_length=20)

    @field_validator("ids")
    @classmethod
    def unique(cls, ids):
        if len(ids) != len(set(ids)):
            raise ValueError("Duplicate selection.")
        return ids


class Approval(Choices):
    replace_conflicts: bool = Field(False, strict=True)


class Evidence(BaseModel):
    source_chunk_ids: list[str]
    source_quote: str
    page_number: int | None


class Related(BaseModel):
    id: UUID
    title: str
    answer: str
    kind: str
    version: int


class Details(BaseModel):
    reason: str = ""
    comparison: Related | None = None
    can_replace: bool = False
    semantic_complete: bool = False


class DraftOut(BaseModel):
    id: UUID
    question: str
    answer: str
    category: str
    evidence: Evidence
    validation_status: Literal[
        "VALID",
        "DUPLICATE",
        "CONFLICT",
        "INSUFFICIENT_EVIDENCE",
        "POLICY_RESTRICTED",
        "NEEDS_REVIEW",
        "VALIDATION_PENDING",
    ]
    details: Details
    approval_status: Literal["Draft", "Approved", "Discarded"]
    updated_at: Timestamp
    published_source_id: UUID | None = None
    indexing_status: str | None = None


class GenerationOut(BaseModel):
    id: UUID
    source_id: UUID
    version_id: UUID
    title: str
    status: str
    error: str | None
    estimated_input: int
    estimated_output: int
    estimated_cost: Decimal | None
    cursor: int
    batches: int
    created_at: Timestamp


class Outcome(BaseModel):
    affected: int
    sources: list[UUID]


class Defaults(BaseModel):
    audience: str
    purpose: str
    max_mb: int
    max_count: int
    model: str
