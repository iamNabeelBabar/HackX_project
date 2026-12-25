"""Run as a module for an explicit rollback-only PostgreSQL reconciliation."""

from datetime import UTC, datetime
from decimal import Decimal
from types import SimpleNamespace
from uuid import uuid4

from pytest import MonkeyPatch
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import ModelPrices, settings
from app.models import User
from app.models.knowledge import Chatbot, Usage
from app.schemas.usage import Report, ReportQuery
from app.services.ai_usage import RequestUsage
from app.services.usage_report import report


def reconcile(db, patch):
    actor = User(
        id=-(uuid4().int % 2_000_000_000 + 1),
        email=f"{uuid4()}@example.invalid",
        name="Fixture",
        kind="individual",
    )
    db.add(actor)
    db.flush()
    first, second = [
        Chatbot(name=name, owner_id=actor.id) for name in ("Museum", "Gallery")
    ]
    db.add_all([first, second])
    db.flush()
    patch.setattr(
        settings,
        "ai_model_prices",
        {
            "chat": ModelPrices(input=1, cached_input="0.5", output=2),
            "embed": ModelPrices(input="0.02"),
        },
    )
    call = RequestUsage(actor.id, "FAQ_GENERATION", "chat", chatbot_id=first.id)
    raw = SimpleNamespace(
        id=str(uuid4()),
        usage_metadata={
            "input_tokens": 100,
            "output_tokens": 30,
            "input_token_details": {"cache_read": 40},
        },
    )
    for _ in range(2):
        call.record(db, raw=raw, commit=False)
    RequestUsage(actor.id, "DOCUMENT_EMBEDDING", "embed", chatbot_id=second.id).record(
        db, inputs=50, commit=False
    )
    records = db.scalars(
        select(Usage).where(Usage.user_id == actor.id).order_by(Usage.model_name)
    ).all()
    assert len(records) == 2
    assert records[0].prices["cached_input"] == "0.5"
    assert [r.usage_source for r in records] == ["reported", "estimated"]
    records[0].created_at = datetime(2026, 3, 1, 18, 59, 59, tzinfo=UTC)
    records[1].created_at = datetime(2026, 3, 1, 19, tzinfo=UTC)
    db.flush()
    patch.setattr(settings, "ai_model_prices", {})

    def view(**filters):
        query = ReportQuery(timezone="Asia/Karachi", **filters)
        return Report.model_validate(report(db, actor, query), from_attributes=True)

    data = view()
    s = data.summary
    assert (
        s.requests,
        s.tokens,
        s.input_tokens,
        s.cached_input_tokens,
        s.output_tokens,
        s.embedding_tokens,
        s.estimated,
    ) == (2, 180, 150, 40, 30, 50, 1)
    chat, embed = Decimal("0.00014"), Decimal("0.000001")
    assert s.cost == chat + embed == sum(row.estimated_cost_usd for row in data.history)
    for groups, labels in (
        (data.daily, ("2026-03-01", "2026-03-02")),
        (data.by_model, ("chat", "embed")),
        (data.by_chatbot, ("Museum", "Gallery")),
        (data.by_operation, ("FAQ_GENERATION", "DOCUMENT_EMBEDDING")),
    ):
        assert {g.label: (g.requests, g.tokens, g.cost) for g in groups} == {
            labels[0]: (1, 130, chat),
            labels[1]: (1, 50, embed),
        }
    assert view(start="2026-03-02", end="2026-03-02").summary.cost == embed
    assert (
        view(chatbot_id=first.id, operation="FAQ_GENERATION", model="chat").summary.cost
        == chat
    )
    RequestUsage(actor.id, "FAQ_VALIDATION", "chat", chatbot_id=first.id).record(
        db, inputs=5, reported=True, commit=False
    )
    RequestUsage(actor.id, "FAQ_VALIDATION", "chat", chatbot_id=first.id).record(
        db, status="Failed", commit=False
    )
    incomplete = view()
    assert incomplete.summary.cost is None and incomplete.summary.unpriced == 2
    assert next(g for g in incomplete.by_model if g.label == "chat").cost is None
    assert any(r.usage_source == "unknown" for r in incomplete.history)
    return actor.id


def test_reconciliation(monkeypatch):
    from sqlalchemy import create_engine

    from app.models import Base

    engine = create_engine(
        "sqlite://", execution_options={"schema_translate_map": {"shadowbyte": None}}
    )
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        reconcile(db, monkeypatch)


if __name__ == "__main__":
    from app.db.session import engine

    assert engine.dialect.name == "postgresql"
    with engine.connect() as conn, MonkeyPatch.context() as patch:
        with Session(conn, join_transaction_mode="rollback_only") as db:
            transaction = conn.begin()
            try:
                uid = reconcile(db, patch)
            finally:
                transaction.rollback()
        assert conn.scalar(select(User.id).where(User.id == uid)) is None
        assert conn.scalar(select(Usage.id).where(Usage.user_id == uid)) is None
    print("PostgreSQL totals, groups, dates, unknown costs and rollback verified.")
