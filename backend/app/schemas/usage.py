from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.knowledge import BotOut, Filters, UsageOut


class ReportQuery(Filters):
    workspace: Literal["individual", "organization", "platform"] = "individual"
    chatbot_id: UUID | None = None
    source_id: UUID | None = None
    model: str = Field("", max_length=120)
    operation: str = Field("", max_length=64)
    page: int = Field(1, ge=1, le=100000)
    size: int = Field(15, ge=1, le=100)


class Group(BaseModel):
    label: str
    tokens: int
    requests: int
    cost: Decimal | None


class Summary(BaseModel):
    tokens: int
    input_tokens: int
    cached_input_tokens: int
    output_tokens: int
    embedding_tokens: int
    requests: int
    cost: Decimal | None
    unpriced: int
    estimated: int
    generated: int
    documents: int


class History(UsageOut):
    id: UUID
    chatbot: str


class Report(BaseModel):
    summary: Summary
    daily: list[Group]
    by_operation: list[Group]
    by_model: list[Group]
    by_chatbot: list[Group]
    history: list[History]
    chatbots: list[BotOut]
    operations: list[str]
    models: list[str]
