from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Request, UploadFile

from app.core.config import limiter, settings
from app.models.knowledge import Generation, Source
from app.routers.dependencies import DB, Current
from app.routers.endpoint.knowledge import Page, Scope, Size, paginate
from app.schemas import intelligence as schema
from app.schemas import usage
from app.schemas.knowledge import DocumentInput, SourceOut
from app.schemas.knowledge import Page as Results
from app.services import faq_review as review
from app.services import knowledge, usage_report
from app.services.documents import upload

router=APIRouter(tags=["AI usage"])
@router.get("/api/v1/ai-usage",response_model=usage.Report)
def report(db:DB,user:Current,filters:Annotated[usage.ReportQuery,Query()]):
    return usage_report.report(db,user,filters)

faq=APIRouter(prefix="/api/v1/chatbots/{chatbot_id}/knowledge",tags=["FAQ review"])

@faq.get("/faq-generation/defaults",response_model=schema.Defaults)
def defaults(db:DB,scope:Scope):
    return review.defaults(db,scope)

@faq.post("/faq-generation/documents",response_model=SourceOut,status_code=202)
@limiter.limit("10/minute")
def upload_source(request:Request,db:DB,scope:Scope,file:UploadFile):
    data=upload(file,max_mb=settings.faq_generation_max_size_mb)
    return knowledge.save_file(db,scope,DocumentInput(visibility_status="Inactive"),data)

@faq.post("/faq-generation/estimate",response_model=schema.GenerationOut,status_code=202)
@limiter.limit("15/minute")
def estimate(request:Request,db:DB,scope:Scope,data:schema.Estimate):
    return review.prepare(db,scope,data)

@faq.post("/faq-generation",response_model=schema.GenerationOut,status_code=202)
@limiter.limit("10/minute")
def start(request:Request,db:DB,scope:Scope,data:schema.Start):
    return review.transition(db,scope,data.job_id,"start")

@faq.get("/faq-generation",response_model=Results[schema.GenerationOut])
def history(db:DB,scope:Scope,page:Page=1,size:Size=15):
    query=review.jobs(scope).join(Source).where(Source.deleted_at.is_(None),Source.chatbot_id==scope.chatbot_id).add_columns(Source.title).order_by(Generation.created_at.desc())
    result=paginate(db,query,page,size,True)
    result["items"]=[dict(vars(job),title=title) for job,title in result["items"]]
    return result

@faq.get("/faq-generation/{job_id}",response_model=schema.GenerationOut)
def status(db:DB,scope:Scope,job_id:UUID):
    return review.present(db,scope,review.get(db,scope,job_id))

@faq.get("/faq-generation/{job_id}/drafts",response_model=list[schema.DraftOut])
def drafts(db:DB,scope:Scope,job_id:UUID):
    job=review.get(db,scope,job_id)
    knowledge.get_source(db,scope,job.source_id,"DOCUMENT")
    return review.draft_list(db,scope,job)

@faq.post("/faq-generation/{job_id}/cancel",response_model=schema.GenerationOut)
def cancel(db:DB,scope:Scope,job_id:UUID):
    return review.transition(db,scope,job_id,"cancel")

@faq.post("/faq-generation/{job_id}/retry",response_model=schema.GenerationOut,status_code=202)
@limiter.limit("15/minute")
def retry(request:Request,db:DB,scope:Scope,job_id:UUID):
    return review.transition(db,scope,job_id,"retry")

@faq.patch("/faq-drafts/{draft_id}",response_model=schema.GenerationOut,status_code=202)
@limiter.limit("20/minute")
def edit(request:Request,db:DB,scope:Scope,draft_id:UUID,data:schema.Edit):
    return review.queue_edit(db,scope,draft_id,"Validate",data)

@faq.post("/faq-drafts/{draft_id}/improve",response_model=schema.GenerationOut,status_code=202)
@limiter.limit("15/minute")
def improve(request:Request,db:DB,scope:Scope,draft_id:UUID,data:schema.Improve):
    return review.queue_edit(db,scope,draft_id,data.action)

@faq.post("/faq-drafts/{draft_id}/regenerate",response_model=schema.GenerationOut,status_code=202)
@faq.post("/faq-drafts/{draft_id}/validate",response_model=schema.GenerationOut,status_code=202)
@limiter.limit("20/minute")
def validate(request:Request,db:DB,scope:Scope,draft_id:UUID):
    return review.queue_edit(db,scope,draft_id,"Regenerate" if request.url.path.endswith("regenerate") else "Validate")

@faq.post("/faq-generation/{job_id}/approve",response_model=schema.Outcome,status_code=202)
@limiter.limit("25/minute")
def approve(request:Request,db:DB,scope:Scope,job_id:UUID,data:schema.Approval):
    return review.decide(db,scope,job_id,data,True)

@faq.post("/faq-generation/{job_id}/discard",response_model=schema.Outcome)
def discard(db:DB,scope:Scope,job_id:UUID,data:schema.Choices):
    return review.decide(db,scope,job_id,data,False)

@faq.post("/faqs/{source_id}/revision",response_model=schema.GenerationOut)
def revision(db:DB,scope:Scope,source_id:UUID):
    return review.revision(db,scope,source_id)

router.include_router(faq)
