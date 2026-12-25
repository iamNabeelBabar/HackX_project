from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import ValidationError
from sqlalchemy import func, select

from app.core.config import limiter
from app.models.knowledge import Activity, Chatbot, Job, Source, Usage, Version
from app.routers.dependencies import DB, Current
from app.schemas import knowledge as schema
from app.schemas import usage
from app.services import knowledge as service
from app.services import usage_report
from app.services.documents import storage, upload
from app.services.knowledge_scope import NamespaceResolver, summary

router = APIRouter(prefix="/api/v1/chatbots", tags=["Knowledge"])
kb = APIRouter(prefix="/{chatbot_id}/knowledge")


def resolve(request: Request, chatbot_id: UUID, user: Current, db: DB):
    return NamespaceResolver.resolve(db, user, chatbot_id, lock=request.method != "GET")


Scope = Annotated[NamespaceResolver, Depends(resolve)]
ListQuery = Annotated[schema.Listing, Query()]
kinds = {"documents": "DOCUMENT", "faqs": "MANUAL_FAQ", "texts": "MANUAL_TEXT"}


@router.get("", response_model=list[schema.BotSummary])
def bots(
    db: DB,
    user: Current,
    workspace: Literal["individual", "organization"] = "individual",
):
    org = NamespaceResolver.workspace(db, user, workspace)
    return db.scalars(
        select(Chatbot)
        .where(Chatbot.owner_id == user.id if org is None else True, Chatbot.organization_id == org)
        .order_by(Chatbot.created_at)
    ).all()


@router.post("", response_model=schema.BotOut, status_code=201)
@limiter.limit("10/minute")
def create_bot(request: Request, db: DB, user: Current, data: schema.BotInput):
    org = NamespaceResolver.workspace(db, user, data.workspace)
    bot = Chatbot(name=data.name, owner_id=user.id, organization_id=org)
    db.add(bot)
    db.commit()
    return bot


def paginate(db, stmt, page, size, rows=False):
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    result = db.execute(stmt.offset((page - 1) * size).limit(size))
    return {"total": total, "items": result.all() if rows else result.scalars().all()}


Page = Annotated[int, Query(ge=1, le=100000)]
Size = Annotated[int, Query(ge=1, le=100)]


@kb.get("/summary", response_model=schema.Summary)
def overview(db: DB, scope: Scope):
    return summary(db, scope)


@kb.get("/sources", response_model=schema.Page[schema.SourceOut])
@kb.get("/documents", response_model=schema.Page[schema.SourceOut])
@kb.get("/texts", response_model=schema.Page[schema.SourceOut])
@kb.get("/faqs", response_model=schema.Page[schema.SourceOut])
def sources(request: Request, db: DB, scope: Scope, filters: ListQuery):
    kind = kinds.get(request.url.path.rsplit("/", 1)[-1])
    if kind:
        filters.knowledge_type = kind
    order = getattr(getattr(Source, filters.sort), filters.direction)()
    result = paginate(
        db,
        scope.matched(filters).order_by(order, Source.id),
        filters.page,
        filters.size,
    )
    result["items"] = [service.serialize(s) for s in result["items"]]
    return result


@kb.get("/activity", response_model=schema.Page[schema.ActivityOut])
def activity(db: DB, scope: Scope, page: Page = 1, size: Size = 20):
    return paginate(
        db,
        select(Activity)
        .where(Activity.chatbot_id == scope.chatbot_id)
        .order_by(Activity.created_at.desc()),
        page,
        size,
    )


@kb.get("/sources/{source_id}/versions", response_model=schema.Page[schema.VersionOut])
def versions(db: DB, scope: Scope, source_id: UUID, page: Page = 1, size: Size = 20):
    service.get_source(db, scope, source_id, deleted=True)
    return paginate(
        db,
        select(Version)
        .where(Version.source_id == source_id)
        .order_by(Version.number.desc()),
        page,
        size,
    )


def job_query(scope):
    return (
        select(Job, Source.title, Source.deleted_at)
        .join(Source)
        .where(
            Source.chatbot_id == scope.chatbot_id, Source.namespace == scope.namespace
        )
    )


def job_out(row):
    job, title, deleted = row
    return dict(vars(job), title=title, deleted=bool(deleted))


@kb.get("/jobs", response_model=schema.Page[schema.JobOut])
def jobs(
    db: DB, scope: Scope, page: Page = 1, size: Size = 20, source_id: UUID | None = None
):
    stmt = job_query(scope)
    if source_id:
        stmt = stmt.where(Source.id == source_id)
    result = paginate(db, stmt.order_by(Job.created_at.desc()), page, size, True)
    result["items"] = [job_out(row) for row in result["items"]]
    return result


@kb.get("/jobs/{job_id}", response_model=schema.JobOut)
def job(db: DB, scope: Scope, job_id: UUID):
    row = db.execute(job_query(scope).where(Job.id == job_id)).first()
    if not row:
        raise HTTPException(404, "Job not found.")
    return job_out(row)


class UsageQuery(schema.Listing):
    source_id: UUID | None = None
    operation: str = ""
    model: str = ""


def usage_query(scope, filters):
    return usage_report.filtered(select(Usage).where(Usage.chatbot_id==scope.chatbot_id),filters)


@kb.get("/usage/summary", response_model=usage.Summary)
def usage_summary(db: DB, scope: Scope, filters: Annotated[UsageQuery, Query()]):
    return usage_report.metrics(db, usage_query(scope, filters))


@kb.get("/usage/daily",response_model=list[usage.Group])
@kb.get("/usage/by-model",response_model=list[usage.Group])
@kb.get("/usage/by-operation",response_model=list[usage.Group])
@kb.get("/usage/by-chatbot",response_model=list[usage.Group])
def usage_groups(request:Request,db:DB,scope:Scope,filters:Annotated[UsageQuery,Query()]):
    stmt=usage_query(scope,filters)
    axis=request.url.path.rsplit("/",1)[-1]
    if axis=="daily":
        return usage_report.daily(db,stmt,filters.timezone)
    return usage_report.groups(db,stmt,{"by-model":Usage.model_name,"by-operation":Usage.operation,"by-chatbot":Usage.chatbot_id}[axis])


@kb.get("/usage/history", response_model=schema.Page[schema.UsageOut])
def usage_history(db: DB, scope: Scope, filters: Annotated[UsageQuery, Query()]):
    return paginate(
        db,
        usage_query(scope, filters).order_by(Usage.created_at.desc()),
        filters.page,
        filters.size,
    )


@kb.post("/faqs/bulk", response_model=list[schema.SourceOut], status_code=202)
@limiter.limit("12/minute")
def add_faqs(request: Request, db: DB, scope: Scope, items: list[schema.FAQInput]):
    if not 1 <= len(items) <= 50:
        raise HTTPException(422, "Provide between 1 and 50 FAQs.")
    records = [service.save(db, scope, item) for item in items]
    db.commit()
    return records


@kb.post("/faqs", response_model=schema.SourceOut, status_code=202)
@limiter.limit("30/minute")
def add_faq(request: Request, db: DB, scope: Scope, data: schema.FAQInput):
    result = service.save(db, scope, data)
    db.commit()
    return result


@kb.patch("/faqs/{source_id}", response_model=schema.SourceOut, status_code=202)
@limiter.limit("30/minute")
def edit_faq(
    request: Request, db: DB, scope: Scope, source_id: UUID, data: schema.FAQInput
):
    result = service.save(db, scope, data, source_id)
    db.commit()
    return result


@kb.post("/texts", response_model=schema.SourceOut, status_code=202)
@limiter.limit("30/minute")
def add_text(request: Request, db: DB, scope: Scope, data: schema.TextInput):
    result = service.save(db, scope, data)
    db.commit()
    return result


@kb.patch("/texts/{source_id}", response_model=schema.SourceOut, status_code=202)
@limiter.limit("30/minute")
def edit_text(
    request: Request, db: DB, scope: Scope, source_id: UUID, data: schema.TextInput
):
    result = service.save(db, scope, data, source_id)
    db.commit()
    return result


def form_input(metadata):
    try:
        return schema.DocumentInput.model_validate_json(metadata)
    except ValidationError:
        raise HTTPException(
            422, "Invalid document title, visibility or validity dates."
        ) from None


@kb.post("/documents", response_model=schema.SourceOut, status_code=202)
@limiter.limit("20/minute")
def add_document(
    request: Request,
    db: DB,
    scope: Scope,
    file: UploadFile,
    metadata: Annotated[str, Form()] = "{}",
):
    return service.save_file(db, scope, form_input(metadata), upload(file))


@kb.put("/documents/{source_id}", response_model=schema.SourceOut, status_code=202)
@limiter.limit("20/minute")
def replace_document(
    request: Request,
    db: DB,
    scope: Scope,
    source_id: UUID,
    file: UploadFile,
    metadata: Annotated[str, Form()] = "{}",
):
    return service.save_file(db, scope, form_input(metadata), upload(file), source_id)


@kb.get("/documents/{source_id}/download")
def download(db: DB, scope: Scope, source_id: UUID):
    v = service.version(db, service.get_source(db, scope, source_id, "DOCUMENT"))
    path = storage.path(v.storage_key)
    if not path.is_file():
        raise HTTPException(404, "Document unavailable.")
    return FileResponse(
        path,
        filename=v.original_filename,
        media_type=v.mime_type,
        headers={"X-Content-Type-Options": "nosniff"},
    )


@kb.post("/sources/{source_id}/retry", response_model=schema.SourceOut, status_code=202)
@kb.post(
    "/sources/{source_id}/reindex", response_model=schema.SourceOut, status_code=202
)
@limiter.limit("30/minute")
def reprocess(request: Request, db: DB, scope: Scope, source_id: UUID):
    return service.reprocess(db, scope, source_id, request.url.path.endswith("/retry"))


@kb.patch("/sources/{source_id}/status", response_model=schema.Changed, status_code=202)
def change_status(db: DB, scope: Scope, source_id: UUID, data: schema.ChangeStatus):
    source = service.get_source(db, scope, source_id, lock=True)
    operation = {
        "Active": "Restored",
        "Inactive": "Deactivated",
        "Archived": "Archive",
    }[data.visibility_status]
    return service.mutate(db, scope, [source], operation, data)


@kb.post("/bulk/preview", response_model=schema.Preview)
def preview(db: DB, scope: Scope, data: schema.Selection):
    return service.preview(db, scope, data)


@kb.post("/bulk/delete", response_model=schema.Changed, status_code=202)
def delete_many(db: DB, scope: Scope, data: schema.Confirm):
    return service.bulk(db, scope, data, "Delete")


@kb.post("/bulk/reindex", response_model=schema.Changed, status_code=202)
@limiter.limit("5/minute")
def reindex_selected(request: Request, db: DB, scope: Scope, data: schema.Selection):
    return service.bulk(db, scope, data, "Reindex")


@kb.post("/bulk/archive", response_model=schema.Changed, status_code=202)
def archive(db: DB, scope: Scope, data: schema.Selection):
    return service.bulk(db, scope, data, "Archive")


@kb.patch("/bulk/status", response_model=schema.Changed, status_code=202)
def status(db: DB, scope: Scope, data: schema.BulkStatus):
    return service.bulk(db, scope, data, "Status")


@kb.patch("/bulk/validity", response_model=schema.Changed, status_code=202)
def validity(db: DB, scope: Scope, data: schema.BulkValidity):
    return service.bulk(db, scope, data, "Validity")


@kb.get("/documents/{source_id}", response_model=schema.Detail)
@kb.get("/texts/{source_id}", response_model=schema.Detail)
@kb.get("/faqs/{source_id}", response_model=schema.Detail)
def detail(request: Request, db: DB, scope: Scope, source_id: UUID):
    source = service.get_source(
        db, scope, source_id, kinds[request.url.path.split("/")[-2]]
    )
    return service.detail(db, scope, source)


@kb.delete("/documents/{source_id}", response_model=schema.Changed, status_code=202)
@kb.delete("/faqs/{source_id}", response_model=schema.Changed, status_code=202)
@kb.delete("/texts/{source_id}", response_model=schema.Changed, status_code=202)
def remove(request: Request, db: DB, scope: Scope, source_id: UUID):
    source = service.get_source(
        db, scope, source_id, kinds[request.url.path.split("/")[-2]], lock=True
    )
    return service.mutate(db, scope, [source], "Delete")


router.include_router(kb)
