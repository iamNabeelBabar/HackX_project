"""Tenant-scoped review commands. No model or vector writes run in an HTTP handler."""

from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select

from app.core.config import settings as cfg
from app.models import Organization, now
from app.models.knowledge import Draft, Generation, Source, Version
from app.schemas.knowledge import FAQInput
from app.services import faq_jobs, knowledge
from app.services import faq_validation as ai


def defaults(db, scope):
    org = db.get(Organization, scope.organization_id) if scope.organization_id else None
    fields = org.fields if org else {}
    return {
        "purpose": fields.get("chatbot_purpose", "")[:1000],
        "audience": fields.get("target_audience", "")[:160],
        "max_count": cfg.faq_max_per_job,
        "max_mb": cfg.faq_generation_max_size_mb,
        "model": cfg.openai_faq_model,
    }


def jobs(scope):
    return select(Generation).where(
        Generation.chatbot_id == scope.chatbot_id, Generation.actor_id == scope.actor
    )


def get(db, scope, jid, lock=False):
    stmt = jobs(scope).where(Generation.id == jid)
    job = db.scalar(stmt.with_for_update() if lock else stmt)
    if not job:
        raise HTTPException(404, "FAQ job not found.")
    return job


def present(db, scope, job):
    source = knowledge.get_source(db, scope, job.source_id, deleted=True)
    return {
        **vars(job),
        "title": source.title,
        "error": job.error,
        "estimated_cost": job.estimated_cost,
    }


def prepare(db, scope, data):
    source = knowledge.get_source(db, scope, data.source_id, "DOCUMENT", lock=True)
    version = knowledge.version(db, source)
    if version.number != source.latest_version:
        raise HTTPException(
            409, "Resolve the pending replacement before generating FAQs."
        )
    if (
        not version.file_size_bytes
        or version.file_size_bytes > cfg.faq_generation_max_size_mb * 1048576
    ):
        raise HTTPException(
            413,
            f"FAQ generation accepts documents up to {cfg.faq_generation_max_size_mb} MB.",
        )
    options = data.model_dump(mode="json", exclude={"source_id"})
    options["purpose"] = defaults(db, scope)["purpose"]
    key = ai.digest(
        [
            scope.actor,
            scope.chatbot_id,
            version.id,
            options,
            cfg.openai_faq_model,
            cfg.faq_policy_version,
        ]
    )
    existing = db.scalar(jobs(scope).where(Generation.fingerprint == key))
    if existing:
        return present(db, scope, existing)
    job = Generation(
        chatbot_id=scope.chatbot_id,
        actor_id=scope.actor,
        source_id=source.id,
        version_id=version.id,
        fingerprint=key,
        options=options,
    )
    db.add(job)
    knowledge.log(db, scope, "FAQ estimate requested", [source])
    db.commit()
    return present(db, scope, job)


def revision(db, scope, sid):
    source = knowledge.get_source(db, scope, sid, "AI_GENERATED_FAQ", lock=True)
    v = knowledge.version(db, source)
    original = db.scalar(
        select(Draft).where(
            Draft.published_version_id == v.id, Draft.approval_status == "Approved"
        )
    )
    if not original:
        raise HTTPException(409, "No approved evidence exists for this version.")
    parent = get(db, scope, original.generation_id)
    faq_jobs.check_version(db, scope, parent, True)
    key = ai.digest([scope.actor, v.id, "revision"])
    previous = db.scalar(jobs(scope).where(Generation.fingerprint == key))
    if previous:
        if db.scalar(
            select(Draft).where(
                Draft.generation_id == previous.id, Draft.approval_status == "Draft"
            )
        ):
            return present(db, scope, previous)
        previous.fingerprint = ai.digest([previous.id, "closed"])
        db.flush()
    job = Generation(
        chatbot_id=scope.chatbot_id,
        actor_id=scope.actor,
        source_id=parent.source_id,
        version_id=parent.version_id,
        fingerprint=key,
        options={
            **parent.options,
            "revision_source": str(sid),
            "revision_version": v.number,
        },
    )
    db.add(job)
    db.flush()
    db.add(
        Draft(
            generation_id=job.id,
            question=original.question,
            answer=original.answer,
            category=original.category,
            evidence=original.evidence,
            details={
                "reason": "Edit this copy and validate it before replacing the approved answer."
            },
        )
    )
    faq_jobs.schedule(db, job, "Ready for review")
    return present(db, scope, job)


def transition(db, scope, jid, action):
    job = get(db, scope, jid, True)
    if action == "cancel":
        if job.available_at or job.status == "Awaiting confirmation":
            faq_jobs.schedule(db, job, "Cancelled")
    elif action == "start" and job.status == "Awaiting confirmation":
        source = faq_jobs.check_version(db, scope, job, True)
        knowledge.log(db, scope, "FAQ generation started", [source])
        faq_jobs.schedule(db, job, "Analyzing content", "generate")
    elif action == "retry" and job.status in ("Failed", "Cancelled"):
        faq_jobs.check_version(db, scope, job, True)
        if job.task == "estimate":
            state = "Extracting"
        elif job.task == "generate":
            state = "Generating FAQs"
        else:
            state = "Validating answers"
        faq_jobs.schedule(db, job, state, job.task)
    elif action == "start" and job.status in ("Extracting", "Cancelled", "Failed"):
        raise HTTPException(409, "Wait for an estimate or retry the job first.")
    return present(db, scope, job)


def draft_list(db, scope, job):
    rows = db.execute(
        select(Draft, Version.source_id, Source.processing_status)
        .outerjoin(Version, Version.id == Draft.published_version_id)
        .outerjoin(
            Source,
            (Source.id == Version.source_id) & (Source.chatbot_id == scope.chatbot_id),
        )
        .where(Draft.generation_id == job.id)
        .order_by(Draft.created_at, Draft.id)
    ).all()
    comparisons = {
        UUID(d.details["comparison"]["id"])
        for d, _, _ in rows
        if d.details.get("comparison")
    }
    visible = (
        set(
            db.scalars(
                scope.sources()
                .with_only_columns(Source.id)
                .where(Source.id.in_(comparisons), Source.deleted_at.is_(None))
            )
        )
        if comparisons
        else set()
    )
    items = []
    for draft, sid, status in rows:
        data = dict(vars(draft), published_source_id=sid, indexing_status=status)
        comparison = draft.details.get("comparison")
        if comparison and UUID(comparison["id"]) not in visible:
            data["details"] = {"reason": "Comparison source removed. Validate again."}
            data["validation_status"] = "VALIDATION_PENDING"
        items.append(data)
    return items


def queue_edit(db, scope, did, action, edit=None):
    jid = db.scalar(
        jobs(scope).join(Draft).where(Draft.id == did).with_only_columns(Generation.id)
    )
    job = get(db, scope, jid, True)
    draft = db.get(Draft, did, with_for_update=True)
    if draft.approval_status != "Draft":
        raise HTTPException(409, "This draft was already reviewed.")
    if job.available_at:
        if draft.action == action and edit is None:
            return present(db, scope, job)
        raise HTTPException(409, "Wait for the current job to finish.")
    faq_jobs.check_version(db, scope, job, True)
    if edit:
        for key, value in edit.model_dump().items():
            setattr(draft, key, value)
    if (
        action == "Validate"
        and draft.validation_status not in ("VALIDATION_PENDING", "DUPLICATE")
        and draft.validation_key == ai.fingerprint(db, scope, job, draft)
    ):
        return present(db, scope, job)
    draft.validation_status = "VALIDATION_PENDING"
    draft.action = action
    draft.details = {}
    faq_jobs.schedule(
        db,
        job,
        "Validating answers" if action == "Validate" else "Improving FAQ",
        "validate",
    )
    return present(db, scope, job)


def decide(db, scope, jid, selection, approve):
    job = get(db, scope, jid, True)
    if job.available_at:
        raise HTTPException(409, "Wait for validation to finish.")
    drafts = db.scalars(
        select(Draft)
        .where(Draft.generation_id == job.id, Draft.id.in_(selection.ids))
        .with_for_update()
    ).all()
    if len(drafts) != len(selection.ids):
        raise HTTPException(404, "Draft not found.")
    if not approve:
        changed = [d for d in drafts if d.approval_status == "Draft"]
        for draft in changed:
            draft.approval_status = "Discarded"
        knowledge.log(
            db,
            scope,
            "FAQ suggestions discarded",
            [knowledge.get_source(db, scope, job.source_id, deleted=True)],
        )
        db.commit()
        return {"affected": len(changed), "sources": []}
    source = faq_jobs.check_version(db, scope, job, True)
    if job.status != "Ready for review":
        raise HTTPException(409, "Finish validation before approval.")
    # Validate the complete selection against the same locked knowledge snapshot before any inserts.
    published = [
        d.published_version_id for d in drafts if d.approval_status == "Approved"
    ]
    approved = (
        list(db.scalars(select(Version.source_id).where(Version.id.in_(published))))
        if published
        else []
    )
    pending = []
    snapshot = ai.comparison_snapshot(db, scope, job)
    for draft in drafts:
        if draft.approval_status == "Approved":
            continue
        if draft.approval_status != "Draft" or draft.validation_key != ai.fingerprint(
            db, scope, job, draft, snapshot
        ):
            raise HTTPException(
                409, "Knowledge changed or this draft was discarded. Validate again."
            )
        replace = None
        if (
            draft.validation_status == "CONFLICT"
            and selection.replace_conflicts
            and draft.details.get("can_replace")
            and len(drafts) == 1
        ):
            target = draft.details["comparison"]
            replace = UUID(target["id"])
            original = knowledge.get_source(db, scope, replace, "MANUAL_FAQ", lock=True)
            if original.current_version != target["version"]:
                raise HTTPException(409, "The other answer changed. Validate again.")
        elif draft.validation_status != "VALID" or not draft.details.get(
            "semantic_complete"
        ):
            raise HTTPException(409, "Resolve validation issues before approving.")
        pending.append((draft, replace))
    created = []
    for draft, replace in pending:
        result = knowledge.save(
            db,
            scope,
            FAQInput(question=draft.question, answer=draft.answer),
            replace,
            generated=True,
        )
        v = knowledge.version(db, result, latest=True)
        draft.approved_by = scope.actor
        draft.approved_at = now()
        draft.approval_status = "Approved"
        draft.published_version_id = v.id
        approved.append(result.id)
        created.append(result)
    if pending:
        knowledge.log(db, scope, "Generated FAQs approved", [source, *created])
    db.commit()
    return {"affected": len(pending), "sources": approved}
