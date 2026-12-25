from typing import Annotated, Literal
from uuid import UUID

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    Header,
    HTTPException,
    Query,
    Request,
)

from app.core.config import limiter
from app.models import User
from app.models.knowledge import Chatbot
from app.routers.dependencies import DB, Current, optional_user
from app.routers.endpoint.chat import Limit, Offset, rate
from app.schemas import Email
from app.schemas.chat import (
    ChatMessageRequest,
    ChatMessageResponse,
    ConversationSummary,
)
from app.schemas.knowledge import AnswerInput
from app.schemas.platform import (
    AccessDecision,
    AccessEntry,
    AccessResult,
    AccessState,
    Dashboard,
    DeclineReview,
    Gap,
    Inbox,
    OrganizationDashboard,
    PermissionBot,
    PlatformDashboard,
    Preferences,
    Publication,
    QuestionDraft,
    Rejection,
    RequestStatus,
    Review,
    SharedBot,
)
from app.services import (
    chat_access,
    conversations,
    governance,
    knowledge,
    publishing,
    resolution,
)
from app.services.dashboard import dashboard
from app.services.knowledge_scope import NamespaceResolver

router = APIRouter(prefix="/api/v1", tags=["Published chat"])
public = APIRouter(prefix="/shared/{public_id}")
manage = APIRouter(prefix="/chatbots/{chatbot_id}")


def audience(
    public_id: UUID,
    db: DB,
    user: Annotated[User | None, Depends(optional_user)],
    x_chat_visitor: Annotated[str | None, Header(pattern="^[a-f0-9]{64}$")] = None,
):
    return publishing.visitor(db, public_id, user, x_chat_visitor)


def owner(request: Request, chatbot_id: UUID, db: DB, user: Current):
    return governance.access(db, user, chatbot_id, lock=request.method != "GET")


Visitor = Annotated[publishing.Audience, Depends(audience)]
Scope = Annotated[NamespaceResolver, Depends(owner)]


@public.get("")
def details(visitor: Visitor) -> SharedBot:
    return publishing.identity(visitor)


@public.get("/access-request")
def access_status(public_id: UUID, db: DB, user: Current) -> AccessState:
    return chat_access.request_access(db, user, public_id)


@public.post("/access-request")
@limiter.limit(rate)
def ask_for_access(
    request: Request, public_id: UUID, db: DB, user: Current
) -> AccessState:
    return chat_access.request_access(db, user, public_id, submit=True)


@router.get("/organization/chat-permissions")
def permissions(db: DB, user: Current, offset: Offset = 0) -> list[PermissionBot]:
    return chat_access.permissions(db, user, offset)


@router.post("/organization/chat-permissions/{chatbot_id}", status_code=204)
def grant(chatbot_id: UUID, data: Email, db: DB, user: Current):
    chat_access.grant(db, user, chatbot_id, data.email)


@router.get("/organization/chat-access")
def access_requests(
    db: DB,
    user: Current,
    status: RequestStatus = "PENDING",
    offset: Offset = 0,
    chatbot_id: UUID | None = None,
) -> list[AccessEntry]:
    return chat_access.requests(db, user, status, offset, chatbot_id)


@router.post("/organization/chat-access/{key}")
@limiter.limit(rate)
def decide_access(
    request: Request, key: UUID, data: AccessDecision, db: DB, user: Current
) -> AccessResult:
    return chat_access.decide(db, user, key, data.action)


@public.get("/conversations", response_model=list[ConversationSummary])
def history(db: DB, visitor: Visitor, offset: Offset = 0, limit: Limit = 30):
    return conversations.history(
        db, visitor.user, visitor.bot.id, offset, limit, visitor
    )


@public.post("/conversations", status_code=201, response_model=ConversationSummary)
@limiter.limit(rate)
def start(request: Request, db: DB, visitor: Visitor, data: Preferences):
    return conversations.create(db, visitor.user, visitor.bot.id, visitor, data.notify)


@public.patch("/conversations/{key}", response_model=ConversationSummary)
def preferences(key: UUID, db: DB, visitor: Visitor, data: Preferences):
    row, _ = conversations.owned(db, visitor.user, key, True, visitor)
    if data.notify and not publishing.identity(visitor).notifications_available:
        raise HTTPException(422, "Email notifications unavailable.")
    row.notify = data.notify
    db.commit()
    return row


@public.get("/conversations/{key}/messages", response_model=list[ChatMessageResponse])
def messages(
    key: UUID, db: DB, visitor: Visitor, offset: Offset = 0, limit: Limit = 50
):
    return conversations.messages(db, visitor.user, key, offset, limit, visitor)


@public.post("/conversations/{key}/messages", response_model=ChatMessageResponse)
@limiter.limit(rate)
def submit(
    request: Request, key: UUID, db: DB, visitor: Visitor, data: ChatMessageRequest
):
    return conversations.submit(db, visitor.user, key, data, audience=visitor)


@manage.get("/publication")
def publication(db: DB, scope: Scope) -> Publication:
    bot = db.get(Chatbot, scope.chatbot_id)
    cfg = governance.configuration(bot)
    return Publication(
        public_id=bot.public_id, status=cfg.status, visibility=cfg.visibility
    )


@manage.get("/unanswered")
def questions(
    db: DB,
    scope: Scope,
    closed: bool = False,
    offset: Offset = 0,
    inbox: bool = False,
    search: Annotated[str, Query(max_length=200)] = "",
    order: Literal["recent", "frequent", "oldest"] = "recent",
) -> Inbox | list[Gap]:
    if inbox:
        return resolution.inbox(db, scope, closed, offset, search, order)
    return resolution.gaps(db, scope, closed, offset)


@manage.post("/unanswered/{key}")
@limiter.limit(rate)
def review(
    request: Request,
    key: UUID,
    data: Review | QuestionDraft | DeclineReview,
    db: DB,
    scope: Scope,
    tasks: BackgroundTasks,
) -> Gap:
    return resolution.review(db, scope, key, data, tasks)


@manage.patch("/unanswered/{key}")
@limiter.limit(rate)
def revise_answer(
    request: Request,
    chatbot_id: UUID,
    key: UUID,
    data: AnswerInput,
    db: DB,
    user: Current,
) -> Gap:
    scope = NamespaceResolver.resolve(db, user, chatbot_id, lock=True)
    return resolution.revise(db, scope, key, data)


@manage.delete("/unanswered/{key}", status_code=204)
def delete_question(chatbot_id: UUID, key: UUID, status: str, db: DB, user: Current):
    scope = NamespaceResolver.resolve(db, user, chatbot_id, lock=True)
    resolution.remove(db, scope, key, status)


@manage.post("/unanswered/{key}/retry", status_code=204)
def retry(key: UUID, db: DB, scope: Scope):
    from app.models.chat import UnansweredQuestion

    gap = db.scalar(
        resolution.production(scope.chatbot_id).where(
            UnansweredQuestion.id == key, UnansweredQuestion.status == "INDEXING"
        )
    )
    if not gap or not gap.source_id:
        raise HTTPException(404, "Pending answer not found.")
    knowledge.reprocess(db, scope, gap.source_id, True)


@manage.get("/rejected")
def rejected(db: DB, scope: Scope, offset: Offset = 0) -> list[Rejection]:
    return resolution.rejected(db, scope, offset)


@manage.post("/access/{key}/restore", status_code=204)
def restore(key: UUID, db: DB, scope: Scope):
    resolution.restore(db, scope, key)


@router.get("/dashboard")
def summary(
    db: DB,
    user: Current,
    workspace: Literal["individual", "organization", "platform"] = "individual",
) -> PlatformDashboard | OrganizationDashboard | Dashboard:
    return dashboard(db, user, workspace)


router.include_router(public)
router.include_router(manage)
