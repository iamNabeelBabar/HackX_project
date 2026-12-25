from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StrictBool, model_validator

from app.schemas.governance import Strict

Label = Annotated[str, Field(min_length=1, max_length=80)]
Question = Annotated[str, Field(min_length=1, max_length=2000)]
Intent = Literal[
    "GREETING",
    "KNOWLEDGE_QUESTION",
    "FOLLOW_UP",
    "CLARIFICATION",
    "OUT_OF_SCOPE",
    "MEDICAL",
    "DANGEROUS",
    "POLICY_RESTRICTED",
    "PROMPT_INJECTION",
    "SENSITIVE_INFORMATION",
    "UNKNOWN",
]


ClarificationSlot = Literal[
    "PROGRAM",
    "LOCATION",
    "DATE",
    "SERVICE",
    "PLAN",
    "PRODUCT",
    "PERIOD",
    "ELIGIBILITY",
    "SUBJECT",
    "DETAIL",
]


class QueryClassification(Strict):
    intent: Intent
    categories: list[Label] = Field(max_length=8)
    requires_retrieval: StrictBool
    requires_clarification: StrictBool
    policy_violation: StrictBool
    matched_policy_ids: list[UUID] = Field(max_length=32)
    risk_level: Literal["LOW", "MEDIUM", "HIGH"]
    reason_code: Label
    standalone_query: Question
    rewrite_needed: StrictBool | None = None
    complex_query: StrictBool = Field(default_factory=bool)
    continuation: StrictBool | None = None
    clarification_slot: ClarificationSlot | None = None
    alternative_query: Question | None = None
    safe_templates: list[Literal["welcome_message", "fallback", "rejection"]] = Field(
        max_length=3
    )


class PolicyDecision(Strict):
    action: Literal["ALLOW", "BLOCK", "CLARIFY", "REDIRECT", "REQUIRE_HUMAN_REVIEW"]
    applicable: dict[str, int]
    matched: list[UUID]


class ChatSourceCitation(Strict):
    chunk_id: UUID
    source_id: UUID
    title: str
    page: int | None
    version: int
    effective_from: datetime | None
    expires_at: datetime | None


class RetrievedSource(ChatSourceCitation):
    score: float


class RetrievalResult(RetrievedSource):
    text: str
    vector_id: str


class EvidenceEvaluation(Strict):
    clarification_slot: ClarificationSlot | None = None
    status: Literal[
        "SUFFICIENT", "PARTIAL", "INSUFFICIENT", "CONFLICTING", "IRRELEVANT"
    ]
    relevant_chunk_ids: list[UUID] = Field(max_length=10)
    missing_information: list[Annotated[str, Field(min_length=1, max_length=200)]] = (
        Field(max_length=5)
    )
    conflicting_chunk_ids: list[UUID] = Field(max_length=10)
    reason_code: Label

    @model_validator(mode="after")
    def consistent(self):
        if self.status in ("SUFFICIENT", "PARTIAL") and not self.relevant_chunk_ids:
            raise ValueError("Evidence required.")
        if self.status == "PARTIAL" and not self.missing_information:
            raise ValueError("Specify what is missing.")
        if self.status == "SUFFICIENT" and self.missing_information:
            raise ValueError("Unresolved information.")
        if self.status != "CONFLICTING" and self.conflicting_chunk_ids:
            raise ValueError("Unresolved conflict.")
        return self


class Claim(Strict):
    text: Annotated[str, Field(min_length=1, max_length=1000)]
    source_chunk_ids: list[UUID] = Field(min_length=1, max_length=5)


class GroundedAnswer(Strict):
    claims: list[Claim] = Field(max_length=10)
    requires_human_review: StrictBool

    @property
    def answer(self) -> str:
        # The text checked by the verifier and shown to the user is identical.
        return " ".join(claim.text for claim in self.claims)


class AnswerValidation(Strict):
    grounded: StrictBool
    compliant: StrictBool
    relevant: StrictBool
    sensitive: StrictBool
    conflicting: StrictBool
    unsupported_numbers: StrictBool


Reason = Literal[
    "REQUIRE_HUMAN_REVIEW",
    "NO_KNOWLEDGE",
    "INSUFFICIENT_EVIDENCE",
    "PARTIAL_KNOWLEDGE",
    "CONFLICTING_KNOWLEDGE",
    "OUTDATED_KNOWLEDGE",
    "VALIDATION_FAILED",
    "PROVIDER_UNAVAILABLE",
]


class FallbackResult(Strict):
    reason: Reason
    message: str


class ConversationTitle(Strict):
    title: Annotated[str, Field(min_length=1, max_length=120)]


class ConversationSummary(ConversationTitle):
    id: UUID
    chatbot_id: UUID
    is_test: bool
    notify: bool = False
    created_at: datetime
    updated_at: datetime


class ChatMessageRequest(Strict):
    content: Question
    idempotency_key: UUID


class PlaygroundRequest(ChatMessageRequest):
    conversation_id: UUID


class ChatMessageResponse(Strict):
    id: UUID
    conversation_id: UUID
    role: Literal["user", "assistant"]
    content: str
    status: str
    response_type: str
    citations: list[ChatSourceCitation]
    created_at: datetime


class Insights(Strict):
    intent: Intent | None
    categories: list[Label] = Field(default_factory=list)
    rewritten: bool = False
    retrieval_attempts: int = 0
    policy_decision: str
    sources: list[RetrievedSource]
    evidence_status: str | None
    validation: str
    validation_issue: str | None = None
    input_tokens: int
    output_tokens: int
    embedding_tokens: int
    requests: int
    cost: Decimal | None
    latency_ms: int
    fallback_reason: Reason | None


class EvaluatedDraft(Strict):
    evidence: EvidenceEvaluation
    draft: GroundedAnswer | None
