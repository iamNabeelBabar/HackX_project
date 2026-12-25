from collections import OrderedDict
from threading import Lock
from time import monotonic

from sqlalchemy import func, or_, select
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import settings
from app.models import now
from app.models.chat import UnansweredQuestion
from app.models.knowledge import Chunk, Draft, Source, Version
from app.prompts import chat
from app.schemas.chat import EvidenceEvaluation, RetrievalResult
from app.services import vectors
from app.services.chat_policy import InvalidResult, ProviderFailure, flags
from app.services.documents import encoding
from app.services.embeddings import EmbeddingService
from app.services.faq_validation import digest, restricted
from app.services.knowledge import question_key

_embeddings = OrderedDict()
_lock = Lock()


def embed(calls, query, versions, context):
    db, scope = calls.db, calls.scope
    revision = db.execute(
        scope.sources().with_only_columns(
            func.max(Source.updated_at),
            func.sum(Source.current_version),
            func.count(Source.id),
        )
    ).one()
    key = digest(
        [
            scope.actor,
            scope.namespace,
            scope.chatbot_id,
            scope.conversation_id,
            settings.openai_embedding_model,
            settings.openai_embedding_dimensions,
            query,
            versions,
            context,
            list(revision),
        ]
    )
    with _lock:
        cached = _embeddings.get(key)
        if cached and monotonic() - cached[0] < 120:
            return cached[1]
    calls.consume()
    vector = EmbeddingService(db, scope).query(query)
    with _lock:
        _embeddings[key] = (monotonic(), vector)
        if len(_embeddings) > 128:
            _embeddings.popitem(last=False)
    return vector


def authorized(scope, cfg, ids):
    return scope.eligible(ids).where(
        Version.processing_status == "Ready",
        or_(
            Source.knowledge_type != "AI_GENERATED_FAQ",
            select(Draft.id)
            .where(
                Draft.published_version_id == Version.id,
                Draft.approval_status == "Approved",
                Draft.approved_by.is_not(None),
            )
            .exists(),
        ),
        Version.superseded_at.is_(None),
        Source.knowledge_type.in_(cfg.knowledge_types),
        Version.embedding_model == settings.openai_embedding_model,
        Version.dimensions == settings.openai_embedding_dimensions,
    )


def outdated(db, scope, ids):
    return bool(
        db.scalar(
            select(Chunk.id)
            .join(Version)
            .join(Source)
            .where(
                Chunk.vector_id.in_(ids),
                Source.chatbot_id == scope.chatbot_id,
                Source.namespace == scope.namespace,
                Source.deleted_at.is_(None),
                Source.visibility_status == "Active",
                Source.current_version == Version.number,
                Source.expires_at <= now(),
            )
            .limit(1)
        )
    )


def retrieve(calls, cfg, query, versions, context):
    db, scope = calls.db, calls.scope
    try:
        vector = embed(calls, query, versions, context)
        scores = {
            m.id: float(m.score)
            for m in vectors.matches(
                scope, vector, limit=cfg.top_k, kinds=cfg.knowledge_types
            )
            if m.score is not None and m.score >= cfg.threshold
        }
    except SQLAlchemyError:
        raise
    except Exception as exc:
        raise ProviderFailure() from exc
    exact_ids = set()
    if "HUMAN_APPROVED_ANSWER" in cfg.knowledge_types:
        # Include the reviewed FAQ even if semantic search missed the visitor's wording.
        gap = UnansweredQuestion
        exact = (
            authorized(scope, cfg, None)
            .join(gap, gap.source_id == Source.id)
            .where(
                Source.knowledge_type == "HUMAN_APPROVED_ANSWER",
                gap.chatbot_id == scope.chatbot_id,
                gap.status == "RESOLVED",
                or_(
                    Version.duplicate_key == question_key(query),
                    func.lower(gap.standalone_query) == query.strip().lower(),
                ),
            )
            .order_by(gap.resolved_at.desc(), Chunk.chunk_index)
            .limit(cfg.top_k)
        )
        exact_ids = set(db.scalars(exact))
        for key in exact_ids:
            scores[key] = 1.0
    if not scores:
        return [], "NO_KNOWLEDGE"
    stmt = authorized(scope, cfg, scores.keys()).add_columns(
        Chunk.id,
        Source.id,
        Source.title,
        Chunk.page_number,
        Version.number,
        Source.effective_from,
        Source.expires_at,
    )
    candidates = []
    terms = set(query.casefold().split())
    for key, text, chunk, source, title, page, version, start, end in db.execute(stmt):
        if flags(text) & {"PROMPT_INJECTION"} or restricted(text) or restricted(title):
            continue
        rank = scores[key] + int(key in exact_ids)
        if cfg.rerank:
            rank += (
                0.15
                * len(terms.intersection(text.casefold().split()))
                / max(1, len(terms))
            )
        candidates.append(
            (
                rank,
                RetrievalResult(
                    vector_id=key,
                    chunk_id=chunk,
                    source_id=source,
                    title=title,
                    page=page,
                    version=version,
                    effective_from=start,
                    expires_at=end,
                    text=text,
                    score=scores[key],
                ),
            )
        )
    results = []
    remaining = cfg.context_tokens
    for _, item in sorted(candidates, key=lambda pair: -pair[0])[: cfg.top_k]:
        text = item.text.strip()
        for other in results:
            if text in other.text:
                text = ""
                break
            if item.source_id == other.source_id:
                # Trim an exact shared boundary in either ranking order.
                for size in range(min(len(other.text), len(text), 2000), 19, -1):
                    if other.text.endswith(text[:size]):
                        text = text[size:]
                        break
                    if other.text.startswith(text[-size:]):
                        text = text[:-size]
                        break
        ids = encoding().encode_ordinary(text)[:remaining]
        if ids and text.strip():
            results.append(item.model_copy(update={"text": encoding().decode(ids)}))
            remaining -= len(ids)
        if not remaining or len(results) >= cfg.max_chunks:
            break
    if results:
        return results, None
    return [], "OUTDATED_KNOWLEDGE" if outdated(
        db, scope, scores.keys()
    ) else "INSUFFICIENT_EVIDENCE"


def passages(items):
    return [
        p.model_dump(
            mode="json", include={"chunk_id", "text", "effective_from", "expires_at"}
        )
        for p in items
    ]


def evaluate(calls, question, items):
    result = calls.ask(
        "EVIDENCE_EVALUATION",
        EvidenceEvaluation,
        chat.EVALUATE,
        {"question": question, "passages": passages(items)},
        1000,
    )
    return checked(result, items)


def checked(result, items):
    if set(result.relevant_chunk_ids + result.conflicting_chunk_ids) - {
        p.chunk_id for p in items
    }:
        raise InvalidResult()
    return result
