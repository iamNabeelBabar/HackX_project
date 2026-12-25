"""Durable FAQ processing. Commit one generation batch or validated draft per turn."""

import logging
from datetime import timedelta

from fastapi import HTTPException
from openai import APIConnectionError, InternalServerError, RateLimitError
from pydantic import ValidationError
from sqlalchemy import func, or_, select

from app.core.config import settings as cfg
from app.models import User, now
from app.models.knowledge import Chunk, Draft, Generation, Source, Version
from app.prompts.faq import GENERATE
from app.schemas.intelligence import Generated
from app.services import faq_validation as ai
from app.services import knowledge
from app.services.ai_usage import cost, prices
from app.services.documents import tokens
from app.services.knowledge_scope import NamespaceResolver, utc
from app.services.vectors import ConfigurationError

logger = logging.getLogger(__name__)


class Stopped(Exception):
    pass


def check_version(db, scope, job, lock=False):
    source = knowledge.get_source(db, scope, job.source_id, "DOCUMENT", lock=lock)
    version = db.get(Version, job.version_id)
    if (
        not version
        or version.source_id != source.id
        or version.number != source.latest_version
        or source.current_version not in (0, version.number)
        or version.file_size_bytes > cfg.faq_generation_max_size_mb * 1048576
    ):
        raise HTTPException(
            409, "Source version changed. Generate from the latest document."
        )
    return source


def checkpoint(db, job):
    # A cancel followed immediately by a retry can already have a new schedule.
    scheduled = job.available_at
    db.refresh(job, with_for_update=True)
    if job.available_at is None or job.available_at != scheduled:
        raise Stopped
    user = db.get(User, job.actor_id, populate_existing=True)
    scope = NamespaceResolver.resolve(db, user, job.chatbot_id)
    db.expire_all()
    check_version(db, scope, job, True)
    return scope


def schedule(db, job, status, task=None, error=None):
    job.task = task or job.task
    job.available_at = now() if task else None
    job.status = status
    job.error = error
    job.retries = 0
    db.commit()


def target(job):
    return min(
        cfg.faq_max_per_job,
        job.options["count"] if job.options["count"] != "Auto" else 20,
    )


def pieces(db, job):
    query = select(Chunk).where(
        Chunk.version_id == job.version_id, Chunk.deleted_at.is_(None)
    )
    count, length, total = db.execute(
        query.with_only_columns(
            func.count(Chunk.id),
            func.sum(func.length(Chunk.chunk_text)),
            func.sum(Chunk.token_count),
        )
    ).one()
    if not count:
        raise ConfigurationError(
            "No extractable text. Check document processing. Scanned pages require OCR."
        )
    if (
        length > cfg.faq_max_characters
        or total > cfg.faq_max_document_tokens
        or count > 1000
    ):
        raise ConfigurationError(
            "Extracted text exceeds the FAQ limit. Use a shorter document."
        )
    groups = []
    size = 0
    for c in db.scalars(query.order_by(Chunk.chunk_index)):
        if not groups or size + c.token_count > cfg.faq_batch_tokens:
            groups.append([])
            size = 0
        groups[-1].append(ai.passage(c))
        size += c.token_count
    # Spread a small requested count across the document instead of using only the beginning.
    if len(groups) > target(job):
        groups = [groups[i * len(groups) // target(job)] for i in range(target(job))]
    return groups


def estimate(db, job):
    source = db.get(Source, job.source_id)
    if source.processing_status in (
        "Queued",
        "Processing",
        "Extracting",
        "Chunking",
    ) and not db.scalar(
        select(Chunk.id).where(Chunk.version_id == job.version_id).limit(1)
    ):
        job.available_at = now() + timedelta(seconds=3)
        db.commit()
        return
    groups = pieces(db, job)
    job.batches = len(groups)
    job.estimated_input = (
        sum(
            tokens(ai.encode(g))
            + tokens(GENERATE)
            + tokens(ai.encode(job.options))
            + 450
            for g in groups
        )
        + target(job) * 1800
    )
    job.estimated_output = target(job) * 500
    job.estimated_cost = cost(
        prices(cfg.openai_faq_model), job.estimated_input, job.estimated_output
    )
    schedule(db, job, "Awaiting confirmation")


def content(candidate):
    return candidate.model_dump(include={"question", "answer", "category"}) | {
        "evidence": candidate.model_dump(exclude={"question", "answer", "category"})
    }


def generate(db, scope, job):
    chunks = pieces(db, job)[job.cursor]
    questions = db.scalars(
        select(Draft.question).where(Draft.generation_id == job.id)
    ).all()
    remaining = target(job) - len(questions)
    count = (remaining + job.batches - job.cursor - 1) // (job.batches - job.cursor)
    db.commit()
    result = ai.invoke(
        db,
        scope,
        job,
        "FAQ_GENERATION",
        Generated,
        GENERATE,
        {
            "limit": count,
            "preferences": job.options,
            "chunks": chunks,
            "existing_questions": [q[:160] for q in questions],
        },
        min(8000, 500 * count + 400),
    )
    checkpoint(db, job)
    seen = {knowledge.question_key(q) for q in questions}
    for candidate in result.faqs[:count]:
        key = knowledge.question_key(candidate.question)
        if key in seen or not ai.grounded(candidate, chunks):
            continue
        seen.add(key)
        db.add(Draft(generation_id=job.id, action="Validate", **content(candidate)))
    job.cursor += 1
    if job.cursor >= job.batches:
        schedule(db, job, "Checking duplicates", "validate")
    else:
        schedule(db, job, "Generating FAQs", "generate")


def review(db, scope, job):
    # Also recover batches persisted before validation was scheduled.
    draft = db.scalar(
        select(Draft)
        .where(
            Draft.generation_id == job.id,
            Draft.approval_status == "Draft",
            or_(Draft.action.is_not(None), Draft.validation_key.is_(None)),
        )
        .order_by(Draft.created_at, Draft.id)
    )
    if not draft:
        schedule(db, job, "Ready for review")
        return
    if draft.action and draft.action != "Validate":
        db.commit()
        revision = ai.improve(db, scope, job, draft)
        checkpoint(db, job)
        for key, value in content(revision).items():
            setattr(draft, key, value)
        draft.action = "Validate"
    else:
        key = ai.fingerprint(db, scope, job, draft)
        db.commit()
        status, details = ai.validate(db, scope, job, draft)
        checkpoint(db, job)
        draft.validation_status = status
        draft.details = details
        draft.validation_key = key
        draft.action = None
    schedule(db, job, "Validating answers", "validate")


def process(db, job):
    scope = checkpoint(db, job)
    if job.task == "estimate":
        estimate(db, job)
    elif job.task == "generate":
        if job.status == "Analyzing content":
            schedule(db, job, "Generating FAQs", "generate")
        else:
            generate(db, scope, job)
    elif job.task == "validate":
        review(db, scope, job)


def fail(db, job, exc, scheduled):
    db.rollback()
    db.refresh(job, with_for_update=True)
    if job.available_at is None or job.available_at != scheduled:
        return
    logger.warning("FAQ job %s failed (%s)", job.id, type(exc).__name__)
    if (
        isinstance(
            exc, (APIConnectionError, RateLimitError, InternalServerError, TimeoutError)
        )
        and job.retries < 2
    ):
        job.retries += 1
        job.available_at = now() + timedelta(seconds=5 * 2**job.retries)
        job.error = "Provider temporarily unavailable. Retrying."
        db.commit()
        return
    error = "Could not complete this step. Check provider access and retry."
    if isinstance(exc, ConfigurationError):
        error = str(exc)
    elif isinstance(exc, HTTPException):
        error = (
            "Document or permissions changed. Start again with an authorized document."
        )
    elif isinstance(exc, ValidationError):
        error = "The structured response failed validation. Retry generation."
    schedule(db, job, "Failed", error=error)


def run_next(make):
    with make() as guard, make() as db:
        ids = guard.scalars(
            select(Generation.id)
            .where(Generation.available_at <= now())
            .order_by(Generation.available_at)
            .limit(32)
        ).all()
        for key in ids:
            if guard.bind.dialect.name == "postgresql" and not guard.scalar(
                select(func.pg_try_advisory_xact_lock(key.int % (2**63 - 1)))
            ):
                continue
            job = db.get(Generation, key)
            if not job or not job.available_at or utc(job.available_at) > now():
                continue
            scheduled = job.available_at
            try:
                process(db, job)
            except Stopped:
                db.rollback()
            except Exception as exc:  # noqa: BLE001 - sanitize third-party failures at the worker boundary
                fail(db, job, exc, scheduled)
            return True
    return False
