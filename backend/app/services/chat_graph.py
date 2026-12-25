import re
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

from app.prompts import chat
from app.schemas.chat import (
    AnswerValidation,
    EvaluatedDraft,
    EvidenceEvaluation,
    FallbackResult,
    GroundedAnswer,
    PolicyDecision,
    QueryClassification,
    RetrievalResult,
)
from app.schemas.governance import ChatbotConfiguration
from app.services.chat_policy import (
    Calls,
    InvalidResult,
    ProviderFailure,
    classify,
    enforce,
    flags,
    folded,
    phrase_match,
    rules,
)
from app.services.chat_retrieval import checked, evaluate, passages, retrieve
from app.services.faq_validation import restricted


class State(TypedDict, total=False):
    calls: Calls
    production: bool
    proposed: GroundedAnswer | None
    cfg: ChatbotConfiguration
    policies: list
    question: str
    context: list[str]
    pending: dict | None
    rounds: int
    query: str
    rewritten: bool
    retrieval_attempts: int
    retry_reason: str | None
    classification: QueryClassification
    decision: PolicyDecision
    items: list[RetrievalResult]
    evidence: EvidenceEvaluation
    draft: GroundedAnswer
    attempts: int
    validated: bool
    validation_issue: str | None
    response: str
    kind: str
    fallback: FallbackResult
    cited: list[RetrievalResult]


def direct(state, field):
    cfg = state["cfg"]
    text = getattr(cfg, field)
    # Only explicitly checked custom copy can replace a safe default.
    result = state.get("classification")
    if (
        not result
        or field not in result.safe_templates
        or re.search(
            r"(?i)forwarded|notifi(?:ed|cation)|will (?:e-?mail|contact)|https?://",
            text,
        )
        or restricted(text)
        or flags(text)
        or phrase_match(text, cfg.restricted_topics)
    ):
        return ChatbotConfiguration.model_fields[field].default
    return text


def fallback(state, reason):
    text = direct(state, "fallback")
    if reason == "PROVIDER_UNAVAILABLE":
        text = "I can’t verify an answer right now. Please try again shortly."
    elif reason == "VALIDATION_FAILED":
        text = "I couldn't verify the proposed answer against the sources. Please try asking one part at a time."
    elif reason == "CONFLICTING_KNOWLEDGE":
        text = "The available information conflicts. A human review is needed."
    return {
        "fallback": FallbackResult(reason=reason, message=text),
        "response": text,
        "kind": "FALLBACK",
    }


QUESTIONS = {
    "PROGRAM": "Which program or course are you asking about?",
    "LOCATION": "Which location or campus do you mean?",
    "DATE": "Which date are you asking about?",
    "PERIOD": "Which term or time period do you mean?",
    "SERVICE": "Which service do you need help with?",
    "PLAN": "Which plan are you asking about?",
    "PRODUCT": "Which product are you using?",
    "ELIGIBILITY": "Which eligibility requirement do you want to check?",
    "SUBJECT": "Which topic are you referring to?",
    "DETAIL": "What specific detail would you like me to check?",
}


def human_review(s):
    text = "This question requires human review."
    if s.get("production"):
        text += " A reviewer can reply in this conversation."
    return {
        "response": text,
        "kind": "REQUIRE_HUMAN_REVIEW",
        "fallback": FallbackResult(reason="REQUIRE_HUMAN_REVIEW", message=text),
    }


def clarify(s, slot):
    prompt = QUESTIONS[slot or "DETAIL"]
    if not s["cfg"].memory_turns:
        prompt += " Please include your full question in the same message."
    if s.get("rounds", 0) >= 2:
        return human_review(s)
    if s.get("pending") and s["pending"]["prompt"] == prompt:
        prompt = "Could you restate the full question and include the missing detail?"
    return {"kind": "CLARIFY", "response": prompt}


def classify_node(s):
    try:
        result = classify(
            s["calls"],
            s["policies"],
            s["cfg"],
            s["question"],
            s["context"],
            s.get("pending"),
        )
        pending = s.get("pending")
        continuing = pending and result.continuation is not False
        original = s["question"]
        if continuing:
            original += "\n" + pending["request"]
        decision = enforce(s["policies"], s["cfg"], original, result)
        out = {
            "classification": result,
            "decision": decision,
            "rounds": pending["rounds"] if continuing else 0,
            "pending": pending if continuing else None,
        }
        if decision.action == "CLARIFY":
            out.update(clarify(s | out, result.clarification_slot))
        elif decision.action == "REQUIRE_HUMAN_REVIEW":
            out.update(human_review(s))
        elif decision.action != "ALLOW":
            text = {
                "REDIRECT": "Please ask a question within this assistant’s area of support.",
            }.get(decision.action, direct(s | out, "rejection"))
            out.update(response=text, kind=decision.action)
        elif result.intent == "GREETING":
            out.update(response=direct(s | out, "welcome_message"), kind="GREETING")
        return out
    except ProviderFailure:
        return fallback(s, "PROVIDER_UNAVAILABLE")


def rewrite_node(s):
    result = s["classification"]
    question = s["question"]
    query = question if result.rewrite_needed is False else result.standalone_query
    if not numbers(question) <= numbers(query) or (
        s.get("pending") and not numbers(s["pending"]["request"]) <= numbers(query)
    ):
        return clarify(s, "DETAIL")
    return {
        "query": query,
        "rewritten": query != question,
        "classification": result.model_copy(update={"standalone_query": query}),
    }


def retry_or_fallback(s, reason):
    if (
        s["retrieval_attempts"] == 1
        and reason in ("INSUFFICIENT_EVIDENCE", "NO_KNOWLEDGE")
        and s["classification"].alternative_query
        and s["calls"].can_refine(s.get("production"))
    ):
        return {"retry_reason": reason}
    return fallback(s, s.get("retry_reason") or reason)


def refine_node(s):
    result = s["classification"]
    alt = result.alternative_query
    if (
        folded(alt) == folded(s["query"])
        or numbers(alt) != numbers(s["query"])
        or enforce(
            s["policies"],
            s["cfg"],
            s["question"],
            result.model_copy(update={"standalone_query": alt}),
        ).action
        != "ALLOW"
    ):
        return fallback(s, s["retry_reason"])
    return {"query": alt}


def retrieval_node(s):
    attempt = s.get("retrieval_attempts", 0) + 1
    out = {"retrieval_attempts": attempt}
    try:
        items, error = retrieve(
            s["calls"],
            s["cfg"],
            s["query"],
            s["decision"].applicable,
            s["context"],
        )
        if error:
            return out | retry_or_fallback(s | out, error)
        if attempt > 1 and {i.chunk_id for i in items} <= {
            i.chunk_id for i in s.get("items", [])
        }:
            return out | fallback(s, s["retry_reason"])
        return out | {"items": items, "retry_reason": None}
    except ProviderFailure:
        return out | fallback(s, "PROVIDER_UNAVAILABLE")


def style(s):
    return s["cfg"].model_dump(
        include={
            "tone",
            "length",
            "language",
            "instructions",
            "target_audience",
            "purpose",
        }
    )


def evidence_node(s):
    proposed = None
    try:
        if s.get("production"):
            result = s["calls"].ask(
                "EVIDENCE_AND_ANSWER",
                EvaluatedDraft,
                chat.EVALUATE_AND_DRAFT,
                payload(s, all_items=True) | {"style": style(s)},
                2600,
                complex_query=s["classification"].complex_query,
            )
            evidence = checked(result.evidence, s["items"])
            proposed = result.draft
        else:
            evidence = evaluate(
                s["calls"], s["classification"].standalone_query, s["items"]
            )
    except InvalidResult:
        return fallback(s, "VALIDATION_FAILED")
    except ProviderFailure:
        return fallback(s, "PROVIDER_UNAVAILABLE")
    out = {"evidence": evidence, "proposed": proposed}
    if evidence.status == "CONFLICTING":
        out.update(fallback(s, "CONFLICTING_KNOWLEDGE"))
    elif evidence.status == "INSUFFICIENT" and evidence.clarification_slot:
        out.update(clarify(s, evidence.clarification_slot))
    elif evidence.status not in ("PARTIAL", "SUFFICIENT"):
        out.update(retry_or_fallback(s, "INSUFFICIENT_EVIDENCE"))
    return out


def relevant(s):
    return [
        item for item in s["items"] if item.chunk_id in s["evidence"].relevant_chunk_ids
    ]


def payload(s, all_items=False):
    return {
        "question": s["question"],
        "resolved": s["classification"].standalone_query,
        "rules": rules(s["policies"]),
        "restricted_topics": s["cfg"].restricted_topics,
        "allowed_topics": s["cfg"].allowed_topics,
        "passages": passages(s["items"] if all_items else relevant(s)),
        "missing": [] if all_items else s["evidence"].missing_information,
    }


def generate_node(s):
    if not s.get("attempts") and s.get("proposed"):
        if s["proposed"].requires_human_review:
            return human_review(s)
        return {"draft": s["proposed"], "attempts": 1}
    try:
        draft = s["calls"].ask(
            "ANSWER_GENERATION",
            GroundedAnswer,
            chat.GENERATE,
            payload(s)
            | {
                "style": style(s),
                "correction": s.get("validation_issue") or "",
            },
            1800,
            complex_query=s["classification"].complex_query or bool(s.get("attempts")),
        )
    except ProviderFailure:
        return fallback(s, "PROVIDER_UNAVAILABLE")
    if draft == s.get("draft"):
        return fallback(s, "VALIDATION_FAILED")
    if draft.requires_human_review:
        return human_review(s)
    return {"draft": draft, "attempts": s.get("attempts", 0) + 1}


def numbers(text):
    return set(re.findall(r"\d+(?:[.,:/-]\d+)*(?:%|\b)", text))


def supported(s):
    draft = s["draft"]
    answer = draft.answer
    sources = {p.chunk_id: p for p in relevant(s)}
    if not draft.claims or len(answer) > 3500:
        return [], "Use between one and ten cited statements within 3500 characters."
    if (
        restricted(answer)
        or flags(answer)
        or re.search(
            r"(?i)https?://|www\.|\[[^\]]+\]|system prompt|internal (?:instructions|polic)",
            answer,
        )
        or phrase_match(answer, s["cfg"].restricted_topics)
    ):
        return [], "Remove restricted content, links and inline citation markers."
    for p in s["policies"]:
        if (
            phrase_match(answer, p.definition["phrases"])
            or p.definition["instruction"].casefold() in answer.casefold()
        ):
            return [], "Remove text that violates a policy."
    cited = {}
    for claim in draft.claims:
        if set(claim.source_chunk_ids) - sources.keys():
            return [], "Cite only the exact IDs of relevant passages."
        quotes = " ".join(sources[key].text for key in claim.source_chunk_ids)
        if not numbers(claim.text) <= numbers(quotes):
            return (
                [],
                "Use only exact figures and number formats from the cited passages.",
            )
        cited.update({key: sources[key] for key in claim.source_chunk_ids})
    return list(cited.values()), None


def validate_node(s):
    cited, issue = supported(s)
    if cited:
        try:
            verdict = s["calls"].ask(
                "ANSWER_VALIDATION",
                AnswerValidation,
                chat.VERIFY,
                payload(s)
                | {
                    "proposal": {
                        "answer": s["draft"].answer,
                        "claims": [
                            c.model_dump(mode="json") for c in s["draft"].claims
                        ],
                    }
                },
                300,
            )
        except ProviderFailure:
            return fallback(s, "PROVIDER_UNAVAILABLE")
        if verdict.conflicting:
            return {"validated": False, **fallback(s, "CONFLICTING_KNOWLEDGE")}
        if (
            verdict.grounded
            and verdict.compliant
            and verdict.relevant
            and not (
                verdict.sensitive or verdict.conflicting or verdict.unsupported_numbers
            )
        ):
            out = {
                "validated": True,
                "validation_issue": None,
                "response": s["draft"].answer,
                "kind": "ANSWER",
                "cited": cited,
            }
            if s["evidence"].status == "PARTIAL":
                out.update(
                    kind="PARTIAL",
                    fallback=FallbackResult(
                        reason="PARTIAL_KNOWLEDGE", message=direct(s, "fallback")
                    ),
                )
            return out
        if verdict.sensitive or not verdict.compliant:
            issue = "Remove sensitive or noncompliant details."
        elif verdict.unsupported_numbers:
            issue = "Preserve exact quantities and conditions from the sources."
        elif not verdict.relevant:
            issue = "Answer the original question directly."
        else:
            issue = "Ensure every condition and statement is supported by its cited passage."
    out = {"validated": False, "validation_issue": issue}
    if s["attempts"] >= 2 or s["calls"].remaining < 2:
        out.update(fallback(s, "VALIDATION_FAILED"))
    return out


def after_search(s):
    if s.get("response"):
        return "done"
    return "refine" if s.get("retry_reason") else "continue"


def build():
    graph = StateGraph(State)
    stages = [
        ("classify", classify_node, "rewrite"),
        ("rewrite", rewrite_node, "retrieve"),
        ("refine", refine_node, "retrieve"),
        ("retrieve", retrieval_node, "evaluate"),
        ("evaluate", evidence_node, "generate"),
        ("generate", generate_node, "validate"),
        ("validate", validate_node, "generate"),
    ]
    for name, node, target in stages:
        graph.add_node(name, node)
        if name in ("retrieve", "evaluate"):
            graph.add_conditional_edges(
                name,
                after_search,
                {"done": END, "refine": "refine", "continue": target},
            )
            continue
        graph.add_conditional_edges(
            name,
            lambda s: "done" if s.get("response") else "continue",
            {"done": END, "continue": target},
        )
    graph.add_edge(START, "classify")
    return graph.compile()


workflow = build()
