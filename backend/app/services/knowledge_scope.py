from dataclasses import dataclass
from datetime import UTC, datetime, time, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import case, func, or_, select

from app.core.config import settings
from app.models import Organization, now
from app.models.knowledge import FAQ, Chatbot, Chunk, Job, Source, Usage, Version
from app.utils.security import is_admin


def utc(value):
    return value.replace(tzinfo=UTC) if value and value.tzinfo is None else value


def bounds(filters):
    zone = ZoneInfo(filters.timezone)

    def midnight(day):
        return datetime.combine(day, time.min, zone).astimezone(UTC)

    return (
        midnight(filters.start) if filters.start else None,
        midnight(filters.end + timedelta(days=1)) if filters.end else None,
    )


def date_query(statement, column, filters):
    start, end = bounds(filters)
    if start:
        statement = statement.where(column >= start)
    if end:
        statement = statement.where(column < end)
    return statement


@dataclass(frozen=True)
class NamespaceResolver:
    chatbot_id: UUID
    actor: int
    organization_id: int | None
    conversation_id: UUID | None = None
    message_id: UUID | None = None

    @staticmethod
    def workspace(db, user, workspace):
        if (
            not user
            or is_admin(user.email)
            or user.kind not in ("individual", "organization")
        ):
            raise HTTPException(403, "Select a workspace first.")
        if workspace == "individual":
            return None
        org = db.scalar(
            select(Organization.id).where(
                Organization.user_id == user.id, Organization.status == "approved"
            )
        )
        if not org or user.kind != "organization":
            raise HTTPException(403, "Organization approval required.")
        return org

    @classmethod
    def resolve(cls, db, user, chatbot_id, lock=False, *, allow_assignment=False):
        query = select(Chatbot).where(Chatbot.id == chatbot_id).execution_options(populate_existing=True)
        bot = db.scalar(query.with_for_update() if lock else query)
        if bot and bot.organization_id:
            admin = db.scalar(select(Organization.user_id).where(
                Organization.id == bot.organization_id, Organization.status == "approved"
            ))
            if admin and allow_assignment and bot.assigned_user_id == user.id:
                cls.workspace(db, user, "individual")
                return cls(bot.id, user.id, bot.organization_id)
            if admin == user.id and user.kind == "organization" and not is_admin(user.email):
                return cls(bot.id, user.id, bot.organization_id)
        elif bot and bot.owner_id == user.id:
            cls.workspace(db, user, "individual")
            return cls(bot.id, user.id, None)
        raise HTTPException(404, "Chatbot not found.")

    @property
    def namespace(self):
        return (
            f"organization_{self.organization_id}"
            if self.organization_id
            else f"individual_{self.actor}"
        )

    def metadata_filter(self, filters=None):
        clauses = [
            {"chatbot_id": {"$eq": str(self.chatbot_id)}},
            {"is_active": {"$eq": True}},
            {"is_approved": {"$eq": True}},
        ]
        if filters and filters.date_field in (
            "created_at",
            "updated_at",
            "expires_at",
            "effective_from",
        ):
            start, end = bounds(filters)
            if start:
                clauses.append({filters.date_field: {"$gte": int(start.timestamp())}})
            if end:
                clauses.append({filters.date_field: {"$lt": int(end.timestamp())}})
        return {"$and": clauses}

    def sources(self):
        return select(Source).where(
            Source.chatbot_id == self.chatbot_id, Source.namespace == self.namespace
        )

    def matched(self, filters):
        stmt = self.sources()
        if filters.date_field == "deleted_at" or filters.status in (
            "Deleting",
            "Deleted",
        ):
            stmt = stmt.where(Source.deleted_at.is_not(None))
        else:
            stmt = stmt.where(Source.deleted_at.is_(None))
        if filters.knowledge_type:
            stmt=stmt.where(Source.knowledge_type.in_(("MANUAL_FAQ","AI_GENERATED_FAQ","HUMAN_APPROVED_ANSWER")) if filters.knowledge_type=="MANUAL_FAQ" else Source.knowledge_type==filters.knowledge_type)
        if filters.status:
            stmt = stmt.where(Source.processing_status == filters.status)
        if filters.visibility == "Expired":
            stmt = stmt.where(Source.expires_at <= now())
        elif filters.visibility:
            stmt = stmt.where(
                Source.visibility_status == filters.visibility,
                or_(Source.expires_at.is_(None), Source.expires_at > now()),
            )
        if filters.q:
            match = lambda field: field.icontains(filters.q, autoescape=True)
            visible = case(
                (Source.current_version > 0, Source.current_version),
                else_=Source.latest_version,
            )
            content = (
                select(Version.id)
                .outerjoin(FAQ)
                .where(
                    Version.source_id == Source.id,
                    Version.number == visible,
                    or_(
                        match(Version.original_filename),
                        match(Version.content),
                        match(FAQ.answer),
                        select(Chunk.id)
                        .where(Chunk.version_id == Version.id, match(Chunk.chunk_text))
                        .exists(),
                    ),
                )
            )
            stmt = stmt.where(or_(match(Source.title), content.exists()))
        return date_query(stmt, getattr(Source, filters.date_field), filters)

    def eligible(self, vector_ids=None, filters=None):
        """Filter every match through the live PostgreSQL version before returning text."""
        instant = now()
        stmt = (
            select(Chunk.vector_id, Chunk.chunk_text)
            .select_from(Chunk).join(Version,Version.id==Chunk.version_id).join(Source,Source.id==Version.source_id)
            .where(
                Source.chatbot_id == self.chatbot_id,
                Source.namespace == self.namespace,
                Source.deleted_at.is_(None),
                Source.current_version == Version.number,
                Source.visibility_status == "Active",
                or_(Source.effective_from.is_(None), Source.effective_from <= instant),
                or_(Source.expires_at.is_(None), Source.expires_at > instant),
                Chunk.deleted_at.is_(None),
                Chunk.vector_id.in_(vector_ids) if vector_ids is not None else True,
            )
        )
        if filters:
            stmt = stmt.where(
                Source.id.in_(self.matched(filters).with_only_columns(Source.id))
            )
        return stmt

    def authoritative(self,db,vector_ids,filters=None):
        texts = dict(db.execute(self.eligible(vector_ids,filters)).all())
        return [texts[key] for key in vector_ids if key in texts]

    def usage(self, source_id=None):
        query = select(Usage).where(
            Usage.chatbot_id == self.chatbot_id,
            Usage.operation.in_(
                [
                    "DOCUMENT_EMBEDDING",
                    "TEXT_EMBEDDING",
                    "FAQ_EMBEDDING",
                    "QUERY_EMBEDDING",
                ]
            ),
        )
        return query.where(Usage.source_id == source_id) if source_id else query


def totals(db, query):
    rows = query.subquery()
    count, priced, tokens, cost = db.execute(
        select(
            func.count(),
            func.count(rows.c.estimated_cost_usd),
            func.sum(rows.c.input_tokens + rows.c.output_tokens),
            func.sum(rows.c.estimated_cost_usd),
        ).select_from(rows)
    ).one()
    available = count == priced and (
        count > 0 or settings.openai_embedding_price_per_1m_tokens is not None
    )
    return {"tokens": tokens or 0, "cost": (cost or 0) if available else None}


def summary(db, scope):
    counts = db.execute(
        select(Source.knowledge_type, func.count(), func.sum(Source.total_chunks))
        .where(Source.chatbot_id == scope.chatbot_id, Source.deleted_at.is_(None))
        .group_by(Source.knowledge_type)
    ).all()
    by_type = {kind: count for kind, count, _ in counts}
    pending = db.scalar(
        select(func.count())
        .select_from(Job)
        .join(Source)
        .where(Source.chatbot_id == scope.chatbot_id, Job.completed_at.is_(None))
    )
    all_usage=select(Usage).where(Usage.chatbot_id==scope.chatbot_id)
    ai=totals(db,all_usage)
    return dict(
        ai_tokens=ai["tokens"],ai_cost=ai["cost"],ai_requests=db.scalar(select(func.count()).select_from(all_usage.subquery())),
        documents=by_type.get("DOCUMENT", 0),
        faqs=sum(by_type.get(kind,0) for kind in ("MANUAL_FAQ","AI_GENERATED_FAQ","HUMAN_APPROVED_ANSWER")),
        texts=by_type.get("MANUAL_TEXT", 0),
        chunks=sum(row[2] for row in counts),
        pending=pending,
        **totals(db, scope.usage()),
    )
