"""Durable, single-use LangGraph waits inside the message transaction.

Only the small JSON wait graph is checkpointed. Live clients, SQL sessions,
source passages and draft answers never enter a saved checkpoint.
"""

from typing import TypedDict

from fastapi import HTTPException
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt


class Wait(TypedDict, total=False):
    key: str
    kind: str
    details: dict
    reply: str


def receive(state):
    return {"reply": interrupt(state["kind"])}


gate = StateGraph(Wait)
gate.add_node("receive", receive)
gate.add_edge(START, "receive")
gate.add_edge("receive", END)


def config(key):
    return {"configurable": {"thread_id": str(key), "checkpoint_ns": ""}}


def pause(key, kind, **details):
    saver = InMemorySaver()
    cfg = config(key)
    gate.compile(checkpointer=saver).invoke(
        {"key": str(key), "kind": kind, "details": details}, cfg
    )
    saved = saver.get_tuple(cfg)
    return {"checkpoint": saved.checkpoint, "metadata": saved.metadata}


def resume(message, kind, reply):
    saved = message.decision["wait"]
    checkpoint = saved["checkpoint"]
    values = checkpoint["channel_values"]
    if values["key"] != str(message.id) or values["kind"] != kind:
        raise HTTPException(409, "This request is no longer pending.")
    # A single interrupted task has no completed sibling writes to replay.
    cfg = config(message.id)
    saver = InMemorySaver()
    saver.put(cfg, checkpoint, saved["metadata"], checkpoint["channel_versions"])
    result = gate.compile(checkpointer=saver).invoke(Command(resume=reply), cfg)
    if result.get("reply") != reply:
        raise HTTPException(409, "Could not resume this request.")
    return result


def consume(message):
    message.decision = {k: v for k, v in message.decision.items() if k != "wait"}
