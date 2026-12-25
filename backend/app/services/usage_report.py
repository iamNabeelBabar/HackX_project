from collections import defaultdict
from decimal import Decimal
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import case, func, or_, select

from app.models.knowledge import Chatbot, Draft, Source, Usage
from app.services.knowledge_scope import NamespaceResolver, date_query, utc
from app.utils.security import is_admin


def authorized(db,user,filters):
    bots=select(Chatbot)
    logs=select(Usage)
    if filters.workspace=="platform":
        if not is_admin(user.email):
            raise HTTPException(403,"Platform usage requires Super Admin access.")
    else:
        org=NamespaceResolver.workspace(db,user,filters.workspace)
        bots=bots.where(Chatbot.organization_id==org, Chatbot.owner_id==user.id if org is None else True)
        logs=logs.where(Usage.organization_id==org,or_(Usage.chatbot_id.is_(None),
            Usage.chatbot_id.in_(bots.with_only_columns(Chatbot.id))))
        if not org:
            logs=logs.where(Usage.user_id==user.id)
    if filters.chatbot_id:
        if not db.scalar(bots.where(Chatbot.id==filters.chatbot_id)):
            raise HTTPException(404,"Chatbot not found.")
        logs=logs.where(Usage.chatbot_id==filters.chatbot_id)
    return bots,logs

def filtered(stmt,f):
    if f.operation:
        stmt=stmt.where(Usage.operation==f.operation)
    if f.model:
        stmt=stmt.where(Usage.model_name==f.model)
    if f.source_id:
        stmt=stmt.where(Usage.source_id==f.source_id)
    return date_query(stmt,Usage.created_at,f)

def metrics(db,stmt,*,resources=True):
    rows=stmt.subquery()
    c=rows.c
    count,priced,amount,inputs,cached,outputs,embeddings,estimated=db.execute(select(
        func.count(),func.count(c.estimated_cost_usd),func.sum(c.estimated_cost_usd),
        func.sum(c.input_tokens),func.sum(c.cached_input_tokens),func.sum(c.output_tokens),
        func.sum(case((c.operation.endswith("_EMBEDDING",autoescape=True),c.input_tokens),else_=0)),
        func.sum(case((c.usage_source=="estimated",1),else_=0))
        ).select_from(rows)).one()
    if not resources:
        return {"tokens": (inputs or 0)+(outputs or 0),"requests": count,"input_tokens": inputs or 0,"output_tokens": outputs or 0,
            "embedding_tokens": embeddings or 0,"cost": (amount or Decimal(0)) if count==priced else None}
    docs=db.scalar(select(func.count()).select_from(Source).where(Source.knowledge_type=="DOCUMENT",Source.current_version>0,
        Source.id.in_(select(c.source_id).where(c.operation=="DOCUMENT_EMBEDDING",c.status=="Succeeded"))))
    generated=db.scalar(select(func.count()).select_from(Draft).where(Draft.generation_id.in_(
        select(c.generation_id).where(c.operation=="FAQ_GENERATION",c.status=="Succeeded"))))
    return {"tokens": (inputs or 0)+(outputs or 0),"requests": count,"input_tokens": inputs or 0,"output_tokens": outputs or 0,
        "cached_input_tokens": cached or 0,"embedding_tokens": embeddings or 0,"estimated": estimated or 0,
        "cost": amount if count==priced else None,"unpriced": count-priced,"documents": docs,"generated": generated}

def groups(db,stmt,field):
    query=stmt.with_only_columns(field,func.count(Usage.id),func.sum(Usage.input_tokens+Usage.output_tokens),
        func.count(Usage.estimated_cost_usd),func.sum(Usage.estimated_cost_usd)).group_by(field).order_by(field)
    return [{"label":str(label),"requests":requests,"tokens":tokens,"cost":cost if requests==priced else None}
        for label,requests,tokens,priced,cost in db.execute(query)]

def daily(db,stmt,zone):
    if db.bind.dialect.name=="postgresql":
        return groups(db,stmt,func.date(func.timezone(zone,Usage.created_at)))
    # SQLite has no IANA timezone support.
    days=defaultdict(lambda:{"requests":0,"tokens":0,"cost":Decimal(0)})
    for stamp,tokens,amount in db.execute(stmt.with_only_columns(Usage.created_at,Usage.input_tokens+Usage.output_tokens,Usage.estimated_cost_usd)):
        row=days[utc(stamp).astimezone(ZoneInfo(zone)).date()]
        row["requests"]+=1
        row["tokens"]+=tokens
        row["cost"]=row["cost"]+amount if amount is not None and row["cost"] is not None else None
    return [{"label":str(day),**value} for day,value in sorted(days.items())]

def report(db,user,f):
    bots,logs=authorized(db,user,f)
    allowed=db.scalars(bots.order_by(Chatbot.name)).all()
    names={str(b.id):b.name for b in allowed}
    def name(key):
        return names.get(str(key),"Account")
    options=db.execute(logs.with_only_columns(Usage.model_name,Usage.operation).distinct()).all()
    stmt=filtered(logs,f)
    by_bot=groups(db,stmt,Usage.chatbot_id)
    for row in by_bot:
        row["label"]=name(row["label"])
    history=db.scalars(stmt.order_by(Usage.created_at.desc(),Usage.id.desc()).offset((f.page-1)*f.size).limit(f.size))
    return {"summary": metrics(db,stmt),"history": [dict(vars(row),chatbot=name(row.chatbot_id)) for row in history],
        "by_chatbot": by_bot,"by_operation": groups(db,stmt,Usage.operation),"by_model": groups(db,stmt,Usage.model_name),
        "daily": daily(db,stmt,f.timezone),"chatbots": allowed,"operations": sorted({o for _,o in options}),"models": sorted({m for m,_ in options})}
