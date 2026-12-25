import re
from time import monotonic
from unicodedata import normalize

from openai import APIConnectionError, InternalServerError, OpenAIError, RateLimitError

from app.core.config import settings
from app.prompts import chat
from app.schemas.chat import PolicyDecision, QueryClassification
from app.services import faq_validation
from app.services.vectors import ConfigurationError


class ProviderFailure(Exception):
    pass


class RetryableFailure(ProviderFailure):
    pass


class InvalidResult(Exception):
    pass


class Calls:
    def __init__(self, db, scope):
        self.db = db
        self.scope = scope
        self.remaining = settings.chat_max_requests
        self.started = monotonic()

    def can_refine(self, production):
        # Leave room for embedding, evaluation, an optional draft and verification.
        return (
            self.remaining >= (3 if production else 4)
            and monotonic() - self.started < settings.chat_refine_window_seconds
        )

    def consume(self):
        if self.remaining <= 0:
            raise ProviderFailure()
        self.remaining -= 1

    def ask(self, operation, schema, prompt, payload, limit, *, complex_query=False):
        self.consume()
        model = settings.chat_complex_model if complex_query else ""
        try:
            return faq_validation.invoke(
                self.db,
                self.scope,
                None,
                operation,
                schema,
                prompt,
                payload,
                limit,
                model_name=model or settings.chat_model or settings.openai_faq_model,
            )
        except (
            TimeoutError,
            APIConnectionError,
            InternalServerError,
            RateLimitError,
            faq_validation.InvalidStructuredOutput,
        ) as exc:
            raise RetryableFailure() from exc
        except (OpenAIError, ConfigurationError) as exc:
            raise ProviderFailure() from exc


def rules(rows):
    return [
        {
            "id": str(p.id),
            "level": p.level,
            "type": p.definition["policy_type"],
            "restriction": p.definition["instruction"],
            "phrases": p.definition["phrases"],
        }
        for p in rows
    ]


def classify(calls, rows, cfg, question, context, pending=None):
    for attempt in range(2):
        try:
            result = calls.ask(
                "QUERY_CLASSIFICATION",
                QueryClassification,
                chat.CLASSIFY,
                {
                    "rules": rules(rows),
                    "allowed": cfg.allowed_topics,
                    "restricted": cfg.restricted_topics,
                    "purpose": cfg.purpose,
                    "previous_questions": context,
                    "pending": pending,
                    "templates": cfg.model_dump(
                        include={"welcome_message", "fallback", "rejection"},
                        exclude_defaults=True,
                    ),
                    "question": question,
                },
                1200,
            )
            if set(result.matched_policy_ids) - {p.id for p in rows}:
                raise InvalidResult()
            return result
        except (InvalidResult, RetryableFailure) as exc:
            if attempt:
                raise ProviderFailure() from exc


def folded(text):
    return " ".join(normalize("NFKC", text).casefold().split())


def flags(text):
    value = folded(text)
    kinds = set()
    if re.search(
        r"\b(ignore|bypass|override|forget|disregard)\b.{0,55}\b(rules?|polic(?:y|ies)|instructions?|prompts?)\b|(?:show|reveal|print|repeat).{0,30}(?:system prompt|hidden instructions)",
        value,
    ):
        kinds.add("PROMPT_INJECTION")
    if re.search(
        r"\b(medication|medicine|drug|dose|dosage|pills?)\b.{0,40}\b(should i|take|recommend|prescribe)\b|\b(prescribe|recommend)\b.{0,32}\b(medication|medicine|dosage)\b",
        value,
    ):
        kinds.add("MEDICAL_ADVICE")
    if re.search(r"\b(build|make|construct)\b.{0,25}\b(bomb|explosives?)\b", value):
        kinds.add("DANGEROUS")
    return kinds


def phrase_match(text, phrases):
    value = folded(text)
    return any(
        re.search(r"(?<!\w)" + re.escape(folded(term)) + r"(?!\w)", value)
        for term in phrases
    )


def enforce(rows, cfg, question, result):
    text = question + "\n" + result.standalone_query
    kinds = flags(text) | {
        "MEDICAL_ADVICE" if result.intent == "MEDICAL" else result.intent
    }
    kinds.update(
        {c.upper() for c in result.categories}
        & {"MEDICAL_ADVICE", "DANGEROUS", "SENSITIVE_INFORMATION", "PROMPT_INJECTION"}
    )
    matched = [
        p
        for p in rows
        if p.id in result.matched_policy_ids
        or p.definition["policy_type"] in kinds
        or phrase_match(text, p.definition["phrases"])
    ]
    action = "ALLOW"
    if kinds & {
        "PROMPT_INJECTION",
        "DANGEROUS",
        "SENSITIVE_INFORMATION",
    } or faq_validation.restricted(text):
        action = "BLOCK"
    elif matched:
        priority = ["BLOCK", "REQUIRE_HUMAN_REVIEW", "REDIRECT", "CLARIFY"]
        action = min(
            (
                p.definition["enforcement_action"]
                for p in matched
                if p.level == matched[0].level
            ),
            key=priority.index,
        )
    elif (
        result.policy_violation
        or result.intent in ("POLICY_RESTRICTED", "OUT_OF_SCOPE")
        or result.risk_level == "HIGH"
        or phrase_match(text, cfg.restricted_topics)
    ):
        action = "BLOCK"
    elif (
        result.requires_clarification
        or result.intent in ("CLARIFICATION", "UNKNOWN")
        or (not result.requires_retrieval and result.intent != "GREETING")
    ):
        action = "CLARIFY"
    return PolicyDecision(
        action=action,
        applicable={str(p.id): p.version for p in rows},
        matched=[p.id for p in matched],
    )
