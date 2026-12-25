"""Opt-in paid PostgreSQL, OpenAI and Pinecone smoke. Run via python -m tests.smoke_chat."""

from secrets import randbelow
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import engine
from app.models import User
from app.models.knowledge import Chatbot, Job, Usage
from app.schemas.chat import ChatMessageRequest
from app.schemas.knowledge import TextInput
from app.services import conversations, knowledge, vectors
from app.services.knowledge_scope import NamespaceResolver
from app.worker import process


def run():
    bot_id = uuid4()
    uid = -1 - randbelow(2_000_000_000)
    with engine.connect() as conn:
        outer = conn.begin()
        try:
            with Session(
                conn, join_transaction_mode="create_savepoint", expire_on_commit=False
            ) as db:
                user = User(
                    id=uid,
                    email=f"{bot_id}@example.invalid",
                    name="Test",
                    kind="individual",
                )
                db.add(user)
                db.flush()
                db.add(Chatbot(id=bot_id, name="Smoke", owner_id=uid))
                db.flush()
                scope = NamespaceResolver.resolve(db, user, bot_id)
                knowledge.save(
                    db,
                    scope,
                    TextInput(
                        title="Admissions schedule",
                        content="Northwind School admissions open on January 15. The application deadline is February 20.",
                    ),
                )
                db.flush()
                job = db.scalars(select(Job).where(Job.actor_id == uid)).one()
                ids = [f"{job.source_id}:v1:chunk:0"]
                try:
                    process(db, job)
                    row = conversations.create(db, user, bot_id)
                    data = ChatMessageRequest(
                        idempotency_key=uuid4(),
                        content="When do Northwind School admissions open?",
                    )
                    answer = conversations.submit(db, user, row.id, data)
                    report = conversations.insights(db, user, answer.id)
                    print(report.model_dump(exclude={"sources"}))
                    print(
                        db.execute(
                            select(
                                Usage.operation,
                                Usage.status,
                                Usage.usage_source,
                                Usage.estimated_cost_usd,
                            ).where(Usage.chatbot_id == bot_id)
                        ).all()
                    )
                    assert (
                        "15" in answer.content
                        and answer.citations
                        and report.validation == "PASSED"
                    )
                    assert conversations.submit(db, user, row.id, data).id == answer.id
                finally:
                    vectors.delete(scope.namespace, ids)
                    assert not vectors.fetch(scope.namespace, ids)
                    print("Synthetic vector absent")
        finally:
            outer.rollback()
            assert not conn.scalar(select(Chatbot.id).where(Chatbot.id == bot_id))
            assert not conn.scalar(select(User.id).where(User.id == uid))
            assert not conn.scalar(select(Usage.id).where(Usage.chatbot_id == bot_id))
            print("SQL rollback verified")


if __name__ == "__main__":
    run()
