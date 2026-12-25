"""OpenAI request accounting shared by synchronous workers and registration."""

from dataclasses import dataclass, field
from decimal import Decimal
from time import monotonic
from uuid import UUID, uuid4

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from app.core.config import ModelPrices, settings
from app.models.knowledge import Usage
from app.services.vectors import ConfigurationError


def prices(model):
    value = settings.ai_model_prices.get(model)
    if value is not None:
        return value
    if model == settings.openai_embedding_model:
        return ModelPrices(input=settings.openai_embedding_price_per_1m_tokens)
    return ModelPrices()


def cost(rate, inputs, outputs=0, cached=0):
    amounts = (
        (inputs - cached, rate.input),
        (outputs, rate.output),
        (cached, rate.cached_input),
    )
    if (
        cached < 0
        or cached > inputs
        or outputs < 0
        or any(n and price is None for n, price in amounts)
    ):
        return None
    return sum((n * price for n, price in amounts if n), Decimal(0)) / 1_000_000


def budget(db, generation_id, model, inputs, outputs=0):
    cap = settings.faq_job_budget_usd
    if cap is None or generation_id is None:
        return
    rate = prices(model)
    proposed = cost(rate, inputs, outputs)
    count, priced, spent = db.execute(
        select(
            func.count(),
            func.count(Usage.estimated_cost_usd),
            func.sum(Usage.estimated_cost_usd),
        ).where(Usage.generation_id == generation_id)
    ).one()
    if proposed is None or count != priced or (outputs and rate.cached_input is None):
        raise ConfigurationError(
            "Configure all model prices before using a spending limit."
        )
    if (spent or 0) + proposed > cap:
        raise ConfigurationError(
            "This request would exceed the FAQ job spending limit."
        )


@dataclass
class RequestUsage:
    actor: int
    operation: str
    model: str
    organization_id: int | None = None
    chatbot_id: UUID | None = None
    source_id: UUID | None = None
    generation_id: UUID | None = None
    started: float = field(default_factory=monotonic)
    identifier: str = field(default_factory=lambda: str(uuid4()))
    conversation_id: UUID | None = None
    message_id: UUID | None = None

    @classmethod
    def scoped(cls, scope, operation, model, source_id=None, generation_id=None):
        return cls(
            scope.actor,
            operation,
            model,
            scope.organization_id,
            scope.chatbot_id,
            source_id,
            generation_id,
            conversation_id=scope.conversation_id,
            message_id=scope.message_id,
        )

    def record(
        self,
        db,
        *,
        raw=None,
        inputs=0,
        outputs=0,
        status="Succeeded",
        reported=False,
        commit=True,
    ):
        usage = getattr(raw, "usage_metadata", None) or {}
        if "input_tokens" in usage and "output_tokens" in usage:
            inputs = usage["input_tokens"]
            outputs = usage["output_tokens"]
            reported = True
        cached = (usage.get("input_token_details") or {}).get("cache_read", 0) or 0
        rate = prices(self.model)
        unknown = status == "Failed" and not reported
        identifier = getattr(raw, "id", None) or self.identifier
        # Deduplicate provider responses atomically, even across worker sessions.
        insert = (
            pg_insert if db.get_bind().dialect.name == "postgresql" else sqlite_insert
        )
        row = insert(Usage).values(
            user_id=self.actor,
            provider="OpenAI",
            model_name=self.model,
            operation=self.operation,
            organization_id=self.organization_id,
            chatbot_id=self.chatbot_id,
            source_id=self.source_id,
            generation_id=self.generation_id,
            conversation_id=self.conversation_id,
            message_id=self.message_id,
            request_identifier=identifier,
            usage_source="reported"
            if reported
            else "unknown"
            if unknown
            else "estimated",
            input_tokens=inputs,
            output_tokens=outputs,
            cached_input_tokens=cached,
            prices=rate.model_dump(mode="json"),
            pricing_snapshot=rate.input,
            estimated_cost_usd=None if unknown else cost(rate, inputs, outputs, cached),
            duration_ms=round((monotonic() - self.started) * 1000),
            status=status,
        )
        db.execute(
            row.on_conflict_do_nothing(index_elements=[Usage.request_identifier])
        )
        if commit and self.message_id is None:
            db.commit()
