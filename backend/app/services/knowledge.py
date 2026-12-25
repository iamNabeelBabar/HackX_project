import json
from hashlib import sha256
from unicodedata import normalize
from uuid import uuid4

from fastapi import HTTPException
from itsdangerous import BadData, URLSafeTimedSerializer
from sqlalchemy import func, or_, select, update

from app.core.config import settings as cfg
from app.models import now
from app.models.knowledge import FAQ, Activity, Job, Source, Version
from app.schemas.knowledge import Entry, FAQInput, SourceOut, TextInput
from app.services.documents import faq_text, storage
from app.services.knowledge_scope import totals, utc

FAQ_KINDS=("MANUAL_FAQ","AI_GENERATED_FAQ","HUMAN_APPROVED_ANSWER")

def normalize_question(question):
    return " ".join(normalize("NFKC",question).casefold().split())

def question_key(question):
    return sha256(normalize_question(question).encode()).hexdigest()

def log(db, scope, operation, sources):
    db.add(
        Activity(
            actor_id=scope.actor,
            chatbot_id=scope.chatbot_id,
            operation=operation,
            source_ids=[str(s.id) for s in sources],
        )
    )


def get_source(db, scope, sid, kind=None, *, lock=False, deleted=False):
    stmt = scope.sources().where(Source.id == sid)
    if not deleted:
        stmt = stmt.where(Source.deleted_at.is_(None))
    if kind:
        stmt = stmt.where(Source.knowledge_type.in_(FAQ_KINDS) if kind in FAQ_KINDS else Source.knowledge_type == kind)
    source = db.scalar(stmt.with_for_update() if lock else stmt)
    if not source:
        raise HTTPException(404, "Knowledge source not found.")
    return source


def version(db, source, latest=False):
    number = (
        source.latest_version
        if latest
        else source.current_version or source.latest_version
    )
    return db.scalar(
        select(Version).where(Version.source_id == source.id, Version.number == number)
    )


def serialize(source, job=None, warning=None):
    item = SourceOut.model_validate(source, from_attributes=True)
    if source.expires_at and utc(source.expires_at) <= now():
        item.visibility_status = "Expired"
    item.job_id = job.id if job else None
    item.warning = warning
    return item


def detail(db, scope, source):
    v = version(db, source)
    faq = db.get(FAQ, v.id) if source.knowledge_type in FAQ_KINDS else None
    return dict(
        **serialize(source).model_dump(),
        **totals(db, scope.usage(source.id)),
        stored_visibility=source.visibility_status,
        question=faq.question if faq else None,
        answer=faq.answer if faq else None,
        content=v.content,
        original_filename=v.original_filename,
        file_size_bytes=v.file_size_bytes,
        total_pages=v.total_pages,
    )


def enqueue(db, scope, source, v, operation):
    source.processing_status = "Deleting" if operation == "Delete" else "Queued"
    job = Job(
        id=uuid4(),
        source_id=source.id,
        version_id=v.id,
        actor_id=scope.actor,
        operation=operation,
    )
    db.add(job)
    return job


def idle(source):
    if source.processing_status not in ("Ready", "Failed"):
        raise HTTPException(409, "Processing is already in progress.")


def apply_metadata(source, data, actor):
    source.updated_by = actor
    source.updated_at = now()
    for field in ("effective_from", "expires_at", "visibility_status"):
        if field in data.model_fields_set:
            value = getattr(data, field)
            if hasattr(value, "astimezone"):
                value = value.astimezone(source.updated_at.tzinfo)
            setattr(source, field, value)
    if (
        source.effective_from
        and source.expires_at
        and utc(source.effective_from) >= utc(source.expires_at)
    ):
        raise HTTPException(422, "Expiration must follow the effective date.")


def save(db, scope, data, sid=None, file=None, *, generated=False, approved_answer=False):
    warning = None
    attrs = {}
    if isinstance(data, FAQInput):
        kind = "HUMAN_APPROVED_ANSWER" if approved_answer else "AI_GENERATED_FAQ" if generated else "MANUAL_FAQ"
        title = data.question
        raw = faq_text(data).encode()
    elif isinstance(data, TextInput):
        kind = "MANUAL_TEXT"
        title = data.title
        raw = data.content.encode()
        attrs["content"] = data.content
    else:
        kind = "DOCUMENT"
        raw, attrs = file
        title = data.title or attrs["original_filename"]
    digest = sha256(raw).hexdigest()
    key = digest
    if kind in FAQ_KINDS:
        key = question_key(title)
    if sid:
        source = get_source(db, scope, sid, kind, lock=True)
        idle(source)
        if source.knowledge_type=="AI_GENERATED_FAQ" and not generated:
            raise HTTPException(409,"Edit this FAQ through human review.")
        prior = version(db, source)
        if prior.content_hash == digest:
            if kind == "DOCUMENT":
                raise HTTPException(409, "This document is unchanged.")
            if not source.current_version:
                raise HTTPException(409, "Retry the existing version.")
            source.title = prior.title = title
            apply_metadata(source, data, scope.actor)
            job = enqueue(db, scope, source, prior, "Metadata")
            log(db, scope, "Updated", [source])
            return serialize(source, job)
    else:
        source = Source(
            id=uuid4(),
            title=title,
            chatbot_id=scope.chatbot_id,
            namespace=scope.namespace,
            knowledge_type=kind,
            created_by=scope.actor,
            updated_by=scope.actor,
        )
        db.add(source)
        db.flush()
    # The mutation dependency holds the chatbot row lock across this check and insert.
    others = (
        select(Source.id)
        .join(Version)
        .where(
            Source.chatbot_id == scope.chatbot_id,
            Source.id != source.id,
            Source.deleted_at.is_(None),
            Source.knowledge_type.in_(FAQ_KINDS) if kind in FAQ_KINDS else Source.knowledge_type == kind,
            or_(
                Version.number == Source.current_version,
                Version.number == Source.latest_version,
            ),
        )
    )
    if db.scalar(others.where(Version.duplicate_key == key)):
        raise HTTPException(
            409,
            "This question already exists."
            if kind in FAQ_KINDS
            else "This content already exists in this chatbot.",
        )
    if kind in FAQ_KINDS and db.scalar(
        others.where(Source.title.istartswith(title[:32].rstrip("?."), autoescape=True))
    ):
        warning = "A similar question exists. Check the answers for conflicts."
    if sid:
        source.latest_version += 1
        if not source.current_version:
            source.title = title
    if source.current_version:
        # Keep the active version's dates and visibility until the replacement commits.
        settings = {
            name: getattr(data, name)
            if name in data.model_fields_set
            else utc(getattr(source, name))
            for name in ("effective_from", "expires_at")
        }
        settings["visibility_status"] = (
            data.visibility_status
            if "visibility_status" in data.model_fields_set
            else source.visibility_status
        )
        if (
            settings["expires_at"]
            and settings["effective_from"]
            and settings["expires_at"] <= settings["effective_from"]
        ):
            raise HTTPException(422, "Expiration must follow the effective date.")
        attrs["pending_metadata"] = Entry(**settings).model_dump(mode="json")
        source.updated_at = now()
        source.updated_by = scope.actor
    else:
        apply_metadata(source, data, scope.actor)
    v = Version(
        id=uuid4(),
        source_id=source.id,
        number=source.latest_version,
        created_by=scope.actor,
        title=title,
        content_hash=digest,
        duplicate_key=key,
        embedding_model=cfg.openai_embedding_model,
        dimensions=cfg.openai_embedding_dimensions,
        **attrs,
    )
    db.add(v)
    db.flush()
    if kind in FAQ_KINDS:
        db.add(FAQ(version_id=v.id, question=data.question, answer=data.answer))
    job = enqueue(db, scope, source, v, "Replace" if sid else "Create")
    log(db, scope, "Updated" if sid else "Created", [source])
    return serialize(source, job, warning)


def save_file(db, scope, data, file, sid=None):
    item = save(db, scope, data, sid, file)
    raw, attrs = file
    try:
        storage.save(attrs["storage_key"], raw)
        db.commit()
    except Exception:
        db.rollback()
        storage.remove(attrs["storage_key"])
        raise
    return item


def reprocess(db, scope, sid, retry):
    source = get_source(db, scope, sid, lock=True, deleted=retry)
    idle(source)
    if retry and source.processing_status != "Failed":
        raise HTTPException(409, "Only a failed job can be retried.")
    if retry:
        previous = db.scalar(
            select(Job).where(Job.source_id == sid).order_by(Job.created_at.desc())
        )
        v = db.get(Version, previous.version_id)
        operation = previous.operation
    else:
        v = version(db, source)
        operation = "Reindex"
    job = enqueue(db, scope, source, v, operation)
    source.updated_by = scope.actor
    source.updated_at = now()
    log(db, scope, "Retried" if retry else "Reindexed", [source])
    db.commit()
    return serialize(source, job)


def selection(db, scope, data, lock=False):
    stmt = (
        scope.matched(data.filters)
        .where(Source.deleted_at.is_(None))
        .order_by(Source.id)
    )
    if data.ids is not None:
        stmt = stmt.where(Source.id.in_(data.ids))
    rows = db.scalars(stmt.with_for_update() if lock else stmt).all()
    if data.ids is not None and len(rows) != len(set(data.ids)):
        raise HTTPException(409, "Selection changed. Refresh and preview again.")
    return rows


signer = URLSafeTimedSerializer(cfg.session_secret, salt="knowledge-deletion-v1")


def fingerprint(scope, data, rows):
    snapshot = [
        scope.actor,
        str(scope.chatbot_id),
        scope.namespace,
        data.filters.model_dump(mode="json"),
        sorted(map(str, data.ids or [])),
        [
            (
                str(s.id),
                s.updated_at.isoformat(),
                s.current_version,
                s.latest_version,
                s.total_chunks,
                s.processing_status,
            )
            for s in rows
        ],
    ]
    return sha256(json.dumps(snapshot, sort_keys=True).encode()).hexdigest()


def preview(db, scope, data):
    rows = selection(db, scope, data)
    return {
        "count": len(rows),
        "documents": sum(s.knowledge_type == "DOCUMENT" for s in rows),
        "faqs": sum(s.knowledge_type in FAQ_KINDS for s in rows),
        "texts": sum(s.knowledge_type == "MANUAL_TEXT" for s in rows),
        "chunks": sum(s.total_chunks for s in rows),
        "preview": signer.dumps(fingerprint(scope, data, rows)),
    }


def mutate(db, scope, rows, operation, data=None):
    if not rows:
        raise HTTPException(409, "No matching knowledge. Refresh and try again.")
    if operation == "Delete":
        db.execute(
            update(Job)
            .where(Job.source_id.in_([s.id for s in rows]), Job.completed_at.is_(None))
            .values(completed_at=now(), status="Failed", error="Cancelled by deletion.")
        )
    versions = {
        v.source_id: v
        for v in db.scalars(
            select(Version)
            .join(Source)
            .where(
                Source.id.in_([s.id for s in rows]),
                Version.number
                == func.coalesce(
                    func.nullif(Source.current_version, 0), Source.latest_version
                ),
            )
        )
    }
    for source in rows:
        source.updated_by = scope.actor
        source.updated_at = now()
        if operation == "Delete":
            source.deleted_at = source.updated_at
            source.visibility_status = "Inactive"
        else:
            idle(source)
            if not source.current_version and operation != "Reindex":
                raise HTTPException(
                    409, "Retry failed sources before changing visibility."
                )
            if operation == "Archive":
                source.visibility_status = "Archived"
            elif data is not None:
                apply_metadata(source, data, scope.actor)
        enqueue(
            db,
            scope,
            source,
            versions[source.id],
            operation if operation in {"Delete", "Reindex"} else "Metadata",
        )
    log(db, scope, ("Bulk " if len(rows) > 1 else "") + operation, rows)
    db.commit()
    return {"affected": len(rows)}


def bulk(db, scope, data, operation):
    rows = selection(db, scope, data, lock=True)
    if operation == "Delete":
        try:
            valid = signer.loads(data.preview, max_age=300) == fingerprint(
                scope, data, rows
            )
        except BadData:
            valid = False
        if not valid:
            raise HTTPException(
                409, "Preview expired or selection changed. Preview again."
            )
    return mutate(db, scope, rows, operation, data)
