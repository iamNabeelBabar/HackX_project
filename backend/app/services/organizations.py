from fastapi import HTTPException
from sqlalchemy import select

from app.models import Organization, User, now
from app.utils.security import is_admin


def serialize(item):
    if not item:
        return None
    return dict(
        **item.fields,
        request_id=str(item.id),
        revision=item.revision,
        status=item.status,
        submitted_at=item.submitted,
        reviewed_at=item.reviewed,
        reason=item.reason,
    )


def owner(db, user):
    if is_admin(user.email):
        raise HTTPException(403, "Use a separate applicant account.")
    return db.scalar(
        select(User)
        .where(User.id == user.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


def submit(db, user, data, revision, *, convert_individual: bool = False):
    user = owner(db, user)
    if user.kind == "individual" and not convert_individual:
        raise HTTPException(409, "Refresh the form and confirm the change from Individual to Organization.")
    item = db.scalar(
        select(Organization).where(Organization.user_id == user.id).with_for_update()
    )
    if item:
        if item.status != "rejected" or item.revision != revision:
            raise HTTPException(
                409, "Request already submitted or changed. Refresh the page."
            )
        item.revision += 1
        item.status = "pending"
        item.reviewed = item.reviewer = item.reason = None
        item.submitted = now()
    else:
        item = Organization(user_id=user.id)
        db.add(item)
    item.fields = data.model_dump()
    user.kind = "organization"
    db.commit()
    return serialize(item)


def decide(db, admin, item_id, data):
    item = db.get(Organization, item_id, with_for_update=True)
    if not item:
        raise HTTPException(404, "Request no longer exists.")
    if item.status != "pending" or item.revision != data.revision:
        raise HTTPException(409, "This request changed. Refresh before reviewing.")
    if item.user_id == admin.id:
        raise HTTPException(403, "You cannot review your own organization.")
    item.status = data.status
    item.reason = data.reason.strip() if data.status == "rejected" else None
    item.reviewer = admin.id
    item.reviewed = now()
    email = db.get(User, item.user_id).email
    db.commit()
    return email
