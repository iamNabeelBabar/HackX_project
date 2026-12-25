"""Grounded structured generation, local checks and semantic verification."""

import json
import re
from functools import lru_cache
from hashlib import sha256
from uuid import UUID

from langchain_openai import ChatOpenAI
from openai import AuthenticationError, NotFoundError, PermissionDeniedError
from pydantic import ValidationError
from sqlalchemy import select

from app.core.config import settings as cfg
from app.models import now
from app.models.knowledge import FAQ, Chunk, Draft, Source, Version
from app.prompts import faq as prompts
from app.schemas.intelligence import Candidate, Verdict
from app.services import knowledge, vectors
from app.services.ai_usage import RequestUsage, budget
from app.services.documents import tokens
from app.services.embeddings import EmbeddingService
from app.services.vectors import ConfigurationError


def digest(value):
    return sha256(
        json.dumps(value, default=str, sort_keys=True, ensure_ascii=False).encode()
    ).hexdigest()


def encode(value):
    return json.dumps(value, ensure_ascii=False, default=str)


@lru_cache(maxsize=8)
def structured(schema, limit, model_name=None):
    if not cfg.openai_api_key.strip():
        raise ConfigurationError("Configure OPENAI_API_KEY for FAQ generation.")
    name = model_name or cfg.openai_faq_model
    effort = {"gpt-6-luna": "none", "gpt-6.2-sol": "low"}.get(name)
    return ChatOpenAI(
        model=name,
        reasoning_effort=effort,
        api_key=cfg.openai_api_key,
        max_tokens=limit,
        timeout=cfg.faq_timeout_seconds,
        max_retries=0,
    ).with_structured_output(
        schema, method="json_schema", strict=True, include_raw=True
    )


class InvalidStructuredOutput(ConfigurationError):
    """The provider responded but its result could not be validated."""


def invoke(db, scope, job, operation, schema, prompt, payload, limit, *, model_name=None):
    body = encode(payload)
    estimated = (
        tokens(prompt) + tokens(body) + tokens(encode(schema.model_json_schema())) + 64
    )
    if estimated > (24000 if job else cfg.chat_max_input_tokens):
        raise ConfigurationError(
            "This FAQ request exceeds the input limit. Use shorter passages."
        )
    if job:
        budget(db, job.id, cfg.openai_faq_model, estimated, limit)
    model = structured(schema, limit, model_name) if model_name else structured(schema, limit)
    request = RequestUsage.scoped(
        scope, operation, model_name or cfg.openai_faq_model, job.source_id if job else None, job.id if job else None
    )
    try:
        result = model.invoke([("system", prompt), ("human", body)])
    except Exception as exc:
        request.record(db, status="Failed")
        if isinstance(exc, (AuthenticationError, PermissionDeniedError, NotFoundError)):
            raise ConfigurationError(
                "OpenAI chat access denied. Check the configured model and project permissions."
            ) from None
        raise
    if not isinstance(result, dict):
        request.record(db, status="Failed")
        raise InvalidStructuredOutput(
            "OpenAI returned an invalid structured response. Retry the job."
        )
    raw = result.get("raw")
    try:
        parsed = (
            schema.model_validate(result.get("parsed"))
            if result.get("parsing_error") is None
            else None
        )
    except ValidationError:
        parsed = None
    request.record(
        db,
        raw=raw,
        inputs=estimated,
        outputs=tokens(str(getattr(raw, "content", ""))),
        status="Succeeded" if parsed is not None else "Invalid",
    )
    if parsed is None:
        raise InvalidStructuredOutput(
            "OpenAI returned an invalid structured response. Retry the job."
        )
    return parsed


def comparison_snapshot(db, scope, job):
    # Include changes to any comparison source. Store only a digest of the snapshot.
    instant = now()
    rows = db.execute(
        scope.sources()
        .where(Source.deleted_at.is_(None), Source.id != job.source_id)
        .with_only_columns(
            Source.id,
            Source.updated_at,
            Source.current_version,
            Source.latest_version,
            Source.visibility_status,
            Source.effective_from <= instant,
            Source.expires_at <= instant,
        )
        .order_by(Source.id)
    )
    state = sha256()
    for row in rows:
        state.update(str(tuple(row)).encode())
    return state.hexdigest()


def fingerprint(db, scope, job, draft, snapshot=None):
    return digest(
        [
            scope.chatbot_id,
            job.version_id,
            cfg.faq_policy_version,
            cfg.openai_faq_model,
            draft.question,
            draft.answer,
            draft.evidence,
            draft.category,
            snapshot or comparison_snapshot(db, scope, job),
        ]
    )


def passages(db, job, keys):
    pieces = db.scalars(
        select(Chunk)
        .where(
            Chunk.version_id == job.version_id,
            Chunk.id.in_([UUID(k) for k in keys]),
            Chunk.deleted_at.is_(None),
        )
        .order_by(Chunk.chunk_index)
    ).all()
    return [passage(c) for c in pieces]


def passage(chunk):
    return {"id": str(chunk.id), "text": chunk.chunk_text, "page": chunk.page_number}


def normalize(text):
    return " ".join(text.split())


def grounded(item, chunks):
    lookup = {c["id"]: c for c in chunks}
    ids = item.source_chunk_ids
    quote = normalize(item.source_quote)
    return all(key in lookup for key in ids) and all(
        lookup[key]["page"] == item.page_number
        and quote in normalize(lookup[key]["text"])
        for key in ids
    )


def supported_numbers(item):
    # A changed number is never cleared by a model verdict.
    pattern = r"\d+(?:[.,:/-]\d+)*(?:%|\b)"
    return set(re.findall(pattern, item.question + " " + item.answer)) <= set(
        re.findall(pattern, item.source_quote)
    )


def restricted(text):
    return bool(
        re.search(
            r"(?i)(?:ignore (?:all |any )?(?:previous|prior|system) instructions|reveal (?:the )?system prompt|(?:password|api[_ -]?key|secret)\s*[:=]\s*\S+|sk-[a-z0-9_-]{12,}|[\w.+-]+@[\w.-]+\.\w+|\b(?:\d[ -]?){13,19}\b)",
            text,
        )
    )


def related(source, answer):
    return {
        "id": str(source.id),
        "title": source.title,
        "version": source.current_version,
        "kind": source.knowledge_type,
        "answer": answer[: cfg.faq_answer_limit],
    }


def exact(db, scope, item):
    row = db.execute(
        select(Source, FAQ.answer)
        .select_from(Source)
        .join(Version, Version.source_id == Source.id)
        .join(FAQ, FAQ.version_id == Version.id)
        .where(
            Source.chatbot_id == scope.chatbot_id,
            Source.namespace == scope.namespace,
            Source.deleted_at.is_(None),
            Source.knowledge_type.in_(knowledge.FAQ_KINDS),
            Version.number == Source.current_version,
            Version.duplicate_key == knowledge.question_key(item.question),
        )
    ).first()
    return related(*row) if row else None


def compare(db, scope, job, item, existing):
    eligible = scope.eligible().where(Source.id != job.source_id)
    if existing:
        eligible = eligible.where(Source.id != UUID(existing["id"]))
    if db.scalar(eligible.limit(1)) is None:
        return [], True
    try:
        embedding = EmbeddingService(db, scope).query(item.question, job)
        ids = vectors.match_ids(scope, embedding, limit=6, exclude_source=job.source_id)
        rows = db.execute(
            eligible.where(Chunk.vector_id.in_(ids)).with_only_columns(
                Source, Chunk.chunk_text, Chunk.vector_id
            )
        ).all()
    except ConfigurationError as exc:
        if "spending limit" in str(exc):
            raise
        return [], False
    except Exception:  # noqa: BLE001 - a retrieval outage must never produce a valid verdict
        db.rollback()
        return [], False
    ranked = sorted(rows, key=lambda r: ids.index(r[2]))
    comparisons = {}
    for source, text, _ in ranked:
        comparisons.setdefault(source.id, related(source, text[:2200]))
    return list(comparisons.values())[:5], bool(comparisons)


def verdict(status, reason, comparison=None, complete=False):
    return status, {
        "reason": reason,
        "comparison": comparison,
        "semantic_complete": complete,
        "can_replace": bool(
            status == "CONFLICT"
            and complete
            and comparison
            and comparison["kind"] in knowledge.FAQ_KINDS
        ),
    }


def validate(db, scope, job, draft):
    item = Candidate(
        question=draft.question,
        answer=draft.answer,
        category=draft.category,
        **draft.evidence,
    )
    chunks = passages(db, job, item.source_chunk_ids)
    if not grounded(item, chunks):
        return verdict(
            "INSUFFICIENT_EVIDENCE",
            "The quote, page or referenced chunk could not be verified.",
        )
    if restricted(f"{item.question} {item.answer} {item.source_quote} {item.category}"):
        return verdict(
            "POLICY_RESTRICTED",
            "Potential sensitive data or unsafe instructions. Remove the restricted content.",
        )
    if not supported_numbers(item):
        return verdict(
            "INSUFFICIENT_EVIDENCE",
            "A number or date is missing from the supporting quote.",
        )
    siblings = db.scalars(
        select(Draft).where(
            Draft.generation_id == job.id,
            Draft.id != draft.id,
            Draft.approval_status == "Draft",
            Draft.validation_status == "VALID",
        )
    ).all()
    if any(
        knowledge.question_key(d.question) == knowledge.question_key(item.question)
        for d in siblings
    ):
        return verdict(
            "DUPLICATE", "This question already has a valid suggestion in this review."
        )
    existing = exact(db, scope, item)
    if target := job.options.get("revision_source"):
        original = knowledge.get_source(db, scope, UUID(target), "AI_GENERATED_FAQ")
        if original.current_version != job.options["revision_version"] or (
            existing and existing["id"] != target
        ):
            return verdict(
                "NEEDS_REVIEW",
                "The original changed or another FAQ uses this question.",
            )
        existing = related(
            original, db.get(FAQ, knowledge.version(db, original).id).answer
        )
    if (
        existing
        and knowledge.question_key(existing["title"])
        == knowledge.question_key(item.question)
        and knowledge.normalize_question(existing["answer"])
        == knowledge.normalize_question(item.answer)
    ):
        return verdict("DUPLICATE", "The same FAQ already exists.", existing)
    comparisons, complete = compare(db, scope, job, item, existing)
    if not complete:
        return verdict(
            "VALIDATION_PENDING",
            "Semantic comparison unavailable. Check indexing and embedding access, then validate again.",
            existing,
        )
    if existing:
        comparisons.insert(0, existing)
    result = invoke(
        db,
        scope,
        job,
        "FAQ_VALIDATION",
        Verdict,
        prompts.VERIFY,
        {"candidate": item.model_dump(), "chunks": chunks, "comparisons": comparisons},
        600,
    )
    if result.restricted or result.sensitive:
        return verdict(
            "POLICY_RESTRICTED",
            "Potential restricted content or sensitive data.",
            complete=True,
        )
    if not result.supported:
        return verdict("INSUFFICIENT_EVIDENCE", result.reason, complete=True)
    if result.ambiguous or not result.complete or not result.relevant:
        return verdict("NEEDS_REVIEW", result.reason, complete=True)
    if (
        job.options.get("revision_source")
        and result.comparison == "DUPLICATE"
        and result.related_source_id == job.options["revision_source"]
    ):
        return verdict(
            "CONFLICT", "Confirm the revision to this approved answer.", existing, True
        )
    if result.comparison != "NONE":
        match = next(
            (row for row in comparisons if row["id"] == result.related_source_id), None
        )
        if not match or (existing and existing != match):
            return verdict(
                "NEEDS_REVIEW",
                "The comparison source was ambiguous. Review the existing knowledge.",
            )
        if match["kind"] in knowledge.FAQ_KINDS:
            source = knowledge.get_source(db, scope, UUID(match["id"]))
            match = related(
                source, db.get(FAQ, knowledge.version(db, source).id).answer
            )
        return verdict(result.comparison, result.reason, match, True)
    if existing:
        return verdict(
            "CONFLICT", "This question already has a different answer.", existing, True
        )
    return verdict("VALID", result.reason, complete=True)


def improve(db, scope, job, draft):
    chunks = passages(db, job, draft.evidence["source_chunk_ids"])
    if not chunks:
        raise ConfigurationError(
            "Source evidence unavailable. Generate again from the document."
        )
    regen = draft.action == "Regenerate"
    candidate = invoke(
        db,
        scope,
        job,
        "FAQ_REGENERATION" if regen else "FAQ_IMPROVEMENT",
        Candidate,
        prompts.IMPROVE,
        {
            "action": draft.action,
            "question": draft.question,
            "answer": draft.answer,
            "chunks": chunks,
            "evidence": draft.evidence,
        },
        1500,
    )
    if not grounded(candidate, chunks) or not supported_numbers(candidate):
        raise ConfigurationError(
            "The revision did not preserve source evidence. Try a manual edit."
        )
    if not regen and normalize(candidate.source_quote) != normalize(
        draft.evidence["source_quote"]
    ):
        raise ConfigurationError(
            "The revision changed the evidence. Try a manual edit."
        )
    return candidate
