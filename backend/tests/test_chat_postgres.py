"""Opt-in integration test against an isolated schema with two PostgreSQL connections."""

import os
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateSchema, DropSchema

from app.db.session import engine
from app.models import Base, Organization, User
from app.models.chat import ChatAccess, Conversation
from app.models.knowledge import Chatbot
from app.schemas.chat import ChatMessageRequest
from app.services.conversations import owned, submit


@pytest.mark.skipif(
    os.getenv("CHAT_TEST_POSTGRES") != "1" or engine.dialect.name != "postgresql",
    reason="Run this file separately with CHAT_TEST_POSTGRES=1 and PostgreSQL",
)
def test_concurrent_turn():
    schema = "chat_test_" + uuid4().hex
    tables = [
        User.__table__,
        Organization.__table__,
        Chatbot.__table__,
        ChatAccess.__table__,
        Conversation.__table__,
    ]
    test_engine = engine.execution_options(schema_translate_map={"shadowbyte": schema})
    with test_engine.begin() as conn:
        conn.execute(CreateSchema(schema))
        Base.metadata.create_all(conn, tables=tables, checkfirst=False)
    try:
        with (
            Session(test_engine, expire_on_commit=False) as first,
            Session(test_engine) as second,
        ):
            user = User(name="Test", email="lock@example.invalid", kind="individual")
            first.add(user)
            first.flush()
            bot = Chatbot(name="Test", owner_id=user.id)
            first.add(bot)
            first.flush()
            one = Conversation(
                chatbot_id=bot.id, participant_id=user.id, title="Locked"
            )
            two = Conversation(
                chatbot_id=bot.id, participant_id=user.id, title="Independent"
            )
            first.add_all([one, two])
            first.commit()
            owned(first, user, one.id, lock=True)
            owned(second, user, two.id, lock=True)
            with pytest.raises(HTTPException) as err:
                submit(
                    second,
                    user,
                    one.id,
                    ChatMessageRequest(content="Hello", idempotency_key=uuid4()),
                )
            assert err.value.status_code == 409
            second.rollback()
            first.rollback()
            owned(second, user, one.id, lock=True)
    finally:
        with test_engine.begin() as conn:
            Base.metadata.drop_all(conn, tables=tables, checkfirst=False)
            conn.execute(DropSchema(schema))
