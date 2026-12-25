from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    create_model,
    field_validator,
    model_validator,
)

from app.schemas.knowledge import plain


class Strict(BaseModel):
    @field_validator("*", mode="before")
    @classmethod
    def no_null_bytes(cls, value):
        if isinstance(value, str) and "\x00" in value:
            raise ValueError("Remove null characters.")
        return value

    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=True, allow_inf_nan=False
    )


Name = Annotated[str, Field(min_length=1, max_length=120), AfterValidator(plain)]
Line = Annotated[str, Field(max_length=500), AfterValidator(plain)]
Action = Literal["BLOCK", "REDIRECT", "CLARIFY", "REQUIRE_HUMAN_REVIEW"]
Level = Literal["PLATFORM", "ORGANIZATION", "OWNER"]
PolicyType = Literal[
    "CUSTOM", "MEDICAL_ADVICE", "DANGEROUS", "SENSITIVE_INFORMATION", "PROMPT_INJECTION"
]


class ChatbotConfiguration(Strict):
    name: Name
    avatar: str = Field("", max_length=8)
    description: Line = ""
    purpose: Line = ""
    target_audience: Line = ""
    welcome_message: Line = "How can I help you?"
    starters: list[Name] = Field(default_factory=list, max_length=6)
    instructions: str = Field("", max_length=1500)
    tone: Literal[
        "Professional", "Friendly", "Formal", "Educational", "Concise", "Custom"
    ] = "Professional"
    length: Literal["Short", "Balanced", "Detailed"] = "Balanced"
    language: Name = "Match the user"
    allowed_topics: list[Name] = Field(default_factory=list, max_length=12)
    restricted_topics: list[Name] = Field(default_factory=list, max_length=12)
    rejection: Line = "I can’t help with that request."
    fallback: Line = "I couldn't find a verified answer to that question in the available information."
    show_citations: StrictBool = True
    memory_turns: int = Field(4, ge=0, le=10, strict=True)
    top_k: int = Field(12, ge=1, le=50, strict=True)
    max_chunks: int = Field(5, ge=1, le=10, strict=True)
    threshold: float = Field(0.30, ge=-1, le=1, strict=True)
    context_tokens: int = Field(3200, ge=256, le=8000, strict=True)
    rerank: StrictBool = False
    knowledge_types: list[
        Literal[
            "DOCUMENT",
            "MANUAL_TEXT",
            "MANUAL_FAQ",
            "AI_GENERATED_FAQ",
            "HUMAN_APPROVED_ANSWER",
        ]
    ] = Field(
        default=[
            "DOCUMENT",
            "MANUAL_TEXT",
            "MANUAL_FAQ",
            "AI_GENERATED_FAQ",
            "HUMAN_APPROVED_ANSWER",
        ],
        min_length=1,
        max_length=5,
    )
    visibility: Literal["PRIVATE", "ORGANIZATION", "AUTHENTICATED", "PUBLIC"] = (
        "PRIVATE"
    )
    warning_limit: int = Field(3, ge=1, le=100, strict=True)
    suspension_days: int = Field(30, ge=1, le=365, strict=True)
    warning_categories: list[Literal["DANGEROUS", "PROMPT_INJECTION"]] = Field(
        default=["DANGEROUS", "PROMPT_INJECTION"], max_length=2
    )
    status: Literal[
        "DRAFT", "TESTING", "PENDING_APPROVAL", "PUBLISHED", "PAUSED", "ARCHIVED"
    ] = "DRAFT"

    @model_validator(mode="after")
    def consistent(self):
        if self.max_chunks > self.top_k:
            raise ValueError("Maximum chunks cannot exceed candidate count.")
        if not self.rejection or not self.fallback or not self.welcome_message:
            raise ValueError("Welcome, rejection and fallback text are required.")
        return self


class Assignment(Strict):
    user_id: int | None = Field(gt=0)


class PolicyDefinition(Strict):
    name: Name
    description: Line = ""
    instruction: Annotated[
        str, Field(min_length=1, max_length=600), AfterValidator(plain)
    ]
    policy_type: PolicyType = "CUSTOM"
    severity: Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"] = "HIGH"
    enforcement_action: Action = "BLOCK"
    enabled: StrictBool = True
    phrases: list[Name] = Field(default_factory=list, max_length=8)


class PolicyCreate(PolicyDefinition):
    organization_id: int | None = Field(None, gt=0)
    chatbot_id: UUID | None = None


class PolicyOut(PolicyCreate):
    id: UUID
    level: Level
    version: int
    created_by: int
    created_at: datetime
    updated_at: datetime


def partial(cls):
    return create_model(
        cls.__name__ + "Patch",
        __base__=Strict,
        **{
            key: (field.rebuild_annotation(), None)
            for key, field in cls.model_fields.items()
        },
    )


ConfigurationPatch = partial(ChatbotConfiguration)
PolicyPatch = partial(PolicyDefinition)
