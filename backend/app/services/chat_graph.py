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


def classify_node(s):
    try:
        result = classify(
            s["calls"], s["policies"], s["cfg"], s["question"], s["context"]
        )
        decision = enforce(s["policies"], s["cfg"], s["question"], result)
        out = {"classification": result, "decision": decision}
        if decision.action != "ALLOW":
            text = {
                "CLARIFY": "Could you clarify what you’d like to know?",
                "REDIRECT": "Please ask a question within this assistant’s area of support.",
                "REQUIRE_HUMAN_REVIEW": "This question requires human review.",
            }.get(decision.action, direct(s | out, "rejection"))
            out.update(response=text, kind=decision.action)
        elif result.intent == "GREETING":
            out.update(response=direct(s | out, "welcome_message"), kind="GREETING")
        return out
    except ProviderFailure:
        return fallback(s, "PROVIDER_UNAVAILABLE")


def retrieval_node(s):
    try:
        items, error = retrieve(
            s["calls"],
            s["cfg"],
            s["classification"].standalone_query,
            s["decision"].applicable,
            s["context"],
        )
        return fallback(s, error) if error else {"items": items}
    except ProviderFailure:
        return fallback(s, "PROVIDER_UNAVAILABLE")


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
    elif evidence.status not in ("PARTIAL", "SUFFICIENT"):
        out.update(fallback(s, "INSUFFICIENT_EVIDENCE"))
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
            return fallback(s, "INSUFFICIENT_EVIDENCE")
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
        )
    except ProviderFailure:
        return fallback(s, "PROVIDER_UNAVAILABLE")
    if draft == s.get("draft"):
        return fallback(s, "VALIDATION_FAILED")
    if draft.requires_human_review:
        return fallback(s, "INSUFFICIENT_EVIDENCE")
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
    if s["attempts"] >= 2:
        out.update(fallback(s, "VALIDATION_FAILED"))
    return out


def build():
    graph = StateGraph(State)
    stages = [
        ("classify", classify_node),
        ("retrieve", retrieval_node),
        ("evaluate", evidence_node),
        ("generate", generate_node),
        ("validate", validate_node),
    ]
    for name, node in stages:
        graph.add_node(name, node)
    graph.add_edge(START, "classify")
    for (name, _), target in zip(
        stages,
        ["retrieve", "evaluate", "generate", "validate", "generate"],
        strict=True,
    ):
        graph.add_conditional_edges(
            name,
            lambda s: "done" if s.get("response") else "continue",
            {"done": END, "continue": target},
        )
    return graph.compile()


workflow = build()
