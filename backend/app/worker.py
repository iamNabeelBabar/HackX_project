"""Run one or more PostgreSQL-backed knowledge workers with python -m app.worker."""

import logging
from array import array
from datetime import timedelta
from itertools import batched
from time import sleep

from fastapi import HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import settings as cfg
from app.db.session import SessionLocal
from app.models import User, now
from app.models.knowledge import Activity, Chunk, Draft, Job, Source, Version
from app.schemas.knowledge import Entry
from app.services import faq_jobs, vectors
from app.services.documents import InvalidDocument, split, storage
from app.services.embeddings import EmbeddingService, validate
from app.services.knowledge import log
from app.services.knowledge_scope import NamespaceResolver, utc

logger = logging.getLogger(__name__)


class Cancelled(Exception):
    pass


def authorized(db, job):
    source = db.get(Source, job.source_id, populate_existing=True, with_for_update=True)
    db.refresh(job)
    if job.completed_at or bool(source.deleted_at) != (job.operation == "Delete"):
        raise Cancelled
    scope = NamespaceResolver.resolve(
        db, db.get(User, job.actor_id, populate_existing=True), source.chatbot_id,
        allow_assignment=source.knowledge_type=="HUMAN_APPROVED_ANSWER",
    )
    if scope.namespace != source.namespace:
        raise HTTPException(403)
    return source, scope


def stage(db, job, status, processed=0):
    source, scope = authorized(db, job)
    source.processing_status = job.status = status
    job.processed_chunks = processed
    job.started_at = job.started_at or now()
    job.error = None
    db.commit()
    return source, scope


def metadata(scope, s, v, c, generated=False):
    pending = Entry(**v.pending_metadata) if v.pending_metadata else None
    fields = {
        "chatbot_id": str(s.chatbot_id),
        "admin_id": str(scope.actor),
        "account_type": "organization" if scope.organization_id else "individual",
        "organization_id": str(scope.organization_id)
        if scope.organization_id
        else None,
        "knowledge_source_id": str(s.id),
        "knowledge_version_id": str(v.id),
        "knowledge_type": "AI_GENERATED_FAQ" if generated else s.knowledge_type,
        "source_title": v.title,
        "original_filename": v.original_filename,
        "chunk_id": str(c.id),
        "chunk_index": c.chunk_index,
        "page_number": c.page_number,
        "content_hash": v.content_hash,
        "version": v.number,
        "is_active": (pending or s).visibility_status == "Active",
        "is_approved": True,
        "embedding_model": cfg.openai_embedding_model,
        "chunk_hash": c.chunk_hash,
    }
    for name in (
        "created_at",
        "updated_at",
        "effective_from",
        "expires_at",
        "activated_at",
    ):
        date = utc(getattr(pending, name, getattr(s, name)))
        if date:
            fields[name] = int(date.timestamp())
    return {key: value for key, value in fields.items() if value is not None}


def cleanup(db, source, delete_all=False):
    query = select(Version.id).where(Version.source_id == source.id)
    if not delete_all:
        query = query.where(Version.number != source.current_version)
    while True:
        ids = db.scalars(
            select(Chunk.vector_id)
            .where(Chunk.version_id.in_(query), Chunk.deleted_at.is_(None))
            .limit(100)
        ).all()
        if not ids:
            break
        db.commit()
        vectors.delete(source.namespace, ids)
        db.execute(
            update(Chunk)
            .where(Chunk.vector_id.in_(ids))
            .values(deleted_at=now(), pending_embedding=None)
        )
        db.commit()
    if delete_all:
        for key in db.scalars(
            select(Version.storage_key).where(
                Version.source_id == source.id, Version.storage_key.is_not(None)
            )
        ):
            storage.remove(key)


def existing_vectors(db, s, chunks):
    # Reuse unchanged chunks within this source only, including successful partial batches.
    keys = {c.chunk_hash for c in chunks}
    candidates = db.execute(
        select(Chunk.vector_id, Chunk.chunk_hash)
        .join(Version)
        .where(
            Version.source_id == s.id,
            Version.embedding_model == cfg.openai_embedding_model,
            Version.dimensions == cfg.openai_embedding_dimensions,
            Chunk.deleted_at.is_(None),
            Chunk.chunk_hash.in_(keys),
        )
        .order_by(Version.number.desc())
        .limit(len(chunks) * 3)
    ).all()
    known = {}
    for group in batched(candidates, 64):
        records = vectors.fetch(s.namespace, [key for key, _ in group])
        for key, digest in group:
            record = records.get(key)
            if (
                record
                and record.get("chunk_hash") == digest
                and record.get("embedding_model") == cfg.openai_embedding_model
                and record.get("chatbot_id") == str(s.chatbot_id)
                and record.get("knowledge_source_id") == str(s.id)
            ):
                known[digest] = record["embedding"]
    return known


def index_chunks(db, scope, s, v, job):
    generated=db.scalar(select(Draft.id).where(Draft.published_version_id==v.id)) is not None
    size = min(cfg.embedding_batch_size, 290000 // cfg.knowledge_chunk_size)
    total = db.scalar(
        select(func.count()).select_from(Chunk).where(Chunk.version_id == v.id)
    )
    job.total_chunks = total
    db.commit()
    for offset in range(0, total, size):
        stage(db, job, "Embedding", offset)
        chunks = db.scalars(
            select(Chunk)
            .where(Chunk.version_id == v.id, Chunk.chunk_index >= offset)
            .order_by(Chunk.chunk_index)
            .limit(size)
        ).all()
        known = existing_vectors(db, s, chunks)
        if (
            v.embedding_model == cfg.openai_embedding_model
            and v.dimensions == cfg.openai_embedding_dimensions
        ):
            known.update(
                {
                    c.chunk_hash: array("f", c.pending_embedding).tolist()
                    for c in chunks
                    if c.pending_embedding
                }
            )
        missing = {c.chunk_hash: c for c in chunks if c.chunk_hash not in known}
        db.commit()
        if missing and job.operation == "Metadata":
            raise vectors.ConfigurationError(
                "Vectors unavailable for this update. Reindex the source."
            )
        if missing:
            values = EmbeddingService(db, scope).embed(
                [c.chunk_text for c in missing.values()], s, missing.values()
            )
            known.update(zip(missing, values, strict=True))
        stage(db, job, "Indexing", offset)
        validate([known[c.chunk_hash] for c in chunks], len(chunks))
        for batch in batched(
            chunks,
            min(
                cfg.pinecone_upsert_batch_size,
                1_900_000 // (cfg.openai_embedding_dimensions * 24 + 9000),
            ),
        ):
            docs = [
                {
                    "_id": c.vector_id,
                    "embedding": known[c.chunk_hash],
                    **metadata(scope, s, v, c, generated),
                }
                for c in batch
            ]
            vectors.client().upsert(namespace=s.namespace, documents=docs)
            vectors.verify(s.namespace, [c.vector_id for c in batch], True, docs)
        for c in chunks:
            c.pending_embedding = None
        db.commit()


def process(db, job):
    deleting = job.operation == "Delete"
    s, scope = stage(db, job, "Deleting" if deleting else "Processing")
    v = db.get(Version, job.version_id)
    if v.source_id != s.id:
        raise HTTPException(403)
    if not deleting:
        if v.number not in (s.current_version, s.latest_version):
            raise vectors.ConfigurationError(
                "Version superseded. Refresh before retrying."
            )
        if not db.scalar(select(Chunk.id).where(Chunk.version_id == v.id).limit(1)):
            stage(db, job, "Extracting")
            pieces = split(db, v)
            first = next(pieces)
            stage(db, job, "Chunking")
            db.add(first)
            for group in batched(pieces, 100):
                db.add_all(group)
                db.flush()
            db.commit()
        index_chunks(db, scope, s, v, job)
        s, scope = authorized(db, job)
        if v.number != s.current_version:
            db.execute(
                update(Version)
                .where(Version.source_id == s.id, Version.number == s.current_version)
                .values(superseded_at=now())
            )
            if v.pending_metadata:
                pending = Entry(**v.pending_metadata)
                s.visibility_status = pending.visibility_status
                s.effective_from = pending.effective_from
                s.expires_at = pending.expires_at
                v.pending_metadata = None
            if db.scalar(select(Draft.id).where(Draft.published_version_id==v.id)):
                s.knowledge_type="AI_GENERATED_FAQ"
            s.current_version = v.number
            s.title = v.title
            s.activated_at = v.activated_at = now()
        v.embedding_model = cfg.openai_embedding_model
        v.dimensions = cfg.openai_embedding_dimensions
        v.processing_status = "Ready"
        job.processed_chunks = s.total_chunks = job.total_chunks
        db.commit()
    cleanup(db, s, deleting)
    s, scope = authorized(db, job)
    s.processing_status = job.status = "Deleted" if deleting else "Ready"
    job.completed_at = now()
    if deleting:
        db.execute(
            update(Version)
            .where(Version.source_id == s.id)
            .values(processing_status="Deleted")
        )
    log(db, scope, "Deleted" if deleting else "Indexed", [s])
    recipient=None
    if s.knowledge_type=="HUMAN_APPROVED_ANSWER":
        from app.services.resolution import indexed
        recipient=indexed(db,s,deleting)
    db.commit()
    if recipient:
        from app.services.resolution import notify
        notify(*recipient)


def failed(db, job, exc):
    db.rollback()
    source = db.get(Source, job.source_id, with_for_update=True, populate_existing=True)
    db.refresh(job)
    if job.completed_at:
        return
    permanent = isinstance(
        exc, (InvalidDocument, HTTPException, vectors.ConfigurationError)
    )
    job.error = (
        str(exc)
        if isinstance(exc, (InvalidDocument, vectors.ConfigurationError))
        else (
            "Access revoked."
            if isinstance(exc, HTTPException)
            else "Processing failed. Check provider connectivity, credentials and quotas, then retry."
        )
    )
    logger.warning("Knowledge job %s failed (%s)", job.id, type(exc).__name__)
    if not permanent and job.retry_count < 3:
        job.retry_count += 1
        job.available_at = now() + timedelta(seconds=5 * 2**job.retry_count)
        source.processing_status = job.status = (
            "Deleting" if source.deleted_at else "Queued"
        )
    else:
        job.completed_at = now()
        source.processing_status = job.status = "Failed"
        v = db.get(Version, job.version_id)
        if v.number != source.current_version:
            v.processing_status = "Failed"
        db.add(
            Activity(
                chatbot_id=source.chatbot_id,
                actor_id=job.actor_id,
                operation="Processing failed",
                source_ids=[str(source.id)],
            )
        )
    db.commit()


def run_once(make=SessionLocal):
    # A separate transaction holds a source lock across stage commits. PostgreSQL
    # releases it on disconnect, so crashed jobs are immediately reclaimable.
    with make() as guard, make() as db:
        stmt = (
            select(Job.id, Job.source_id)
            .where(Job.completed_at.is_(None), Job.available_at <= now())
            .order_by(Job.available_at)
            .limit(64)
        )
        for jid, sid in guard.execute(stmt).all():
            if guard.bind.dialect.name == "postgresql" and not guard.scalar(
                select(func.pg_try_advisory_xact_lock(sid.int % (2**63 - 1)))
            ):
                continue
            job = db.get(Job, jid)
            if not job or job.completed_at or utc(job.available_at) > now():
                continue
            try:
                process(db, job)
            except Cancelled:
                db.rollback()
            except Exception as exc:  # noqa: BLE001 - persist failures without logging provider payloads
                failed(db, job, exc)
            return True
    return faq_jobs.run_next(make)


if __name__ == "__main__":
    while True:
        try:
            if not run_once():
                sleep(3)
        except SQLAlchemyError:
            logger.error("Database connection unavailable. Retrying.")
            sleep(10)
