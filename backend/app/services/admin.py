from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import Login, Organization, User
from app.services.organizations import serialize
from app.utils.security import is_admin

size = 20


def overview(db: Session, status: str, page: int, users_page: int, search: str = ""):
    counts = dict(
        db.execute(
            select(Organization.status, func.count()).group_by(Organization.status)
        ).all()
    )
    kinds = dict(db.execute(select(User.kind, func.count()).group_by(User.kind)).all())
    users = directory(db, users_page)
    filters = [Organization.status == status]
    if term := search.strip():
        filters.append(
            or_(
                Organization.fields["organization_name"]
                .as_string()
                .icontains(term, autoescape=True),
                Organization.fields["official_email"]
                .as_string()
                .icontains(term, autoescape=True),
            )
        )
    matched = (
        db.scalar(select(func.count(Organization.id)).where(*filters))
        if term
        else counts.get(status, 0)
    )
    items = db.execute(
        select(Organization, User.name, User.email)
        .join(User, Organization.user_id == User.id)
        .where(*filters)
        .order_by(Organization.submitted.desc(), Organization.id.desc())
        .offset((page - 1) * size)
        .limit(size)
    )
    return {
        "total": sum(kinds.values()),
        "individuals": kinds.get("individual", 0),
        "counts": counts,
        "matched": matched,
        "size": size,
        "users": users["users"],
        "requests": [
            dict(**serialize(o), owner=name, email=email) for o, name, email in items
        ],
    }


def history(db: Session, user_id: int, page: int):
    events = db.execute(
        select(Login.method, Login.created)
        .where(Login.user_id == user_id)
        .order_by(Login.id.desc())
        .limit(size)
        .offset((page - 1) * size)
    )
    return [{"method": m, "created": t} for m, t in events]


def directory(
    db: Session,
    page: int,
    search: str = "",
    role: str = "",
    method: str = "",
    *,
    count: bool = False,
):
    filters = []
    if search.strip():
        term = search.strip()
        filters.append(
            or_(
                User.name.icontains(term, autoescape=True),
                User.email.icontains(term, autoescape=True),
            )
        )
    admin = settings.super_admin_email.strip().lower()
    if role == "Super Admin":
        filters.append(User.email == admin)
    elif role:
        filters.extend([User.email != admin, User.kind == role])
    if method:
        filters.append(
            User.google_id.is_not(None)
            if method == "Google"
            else User.google_id.is_(None)
        )
    users = db.execute(
        select(
            User.id,
            User.email,
            User.name,
            User.kind,
            User.created,
            User.last_login,
            User.google_id.is_not(None).label("google"),
        )
        .where(*filters)
        .order_by(User.last_login.desc(), User.id.desc())
        .offset((page - 1) * size)
        .limit(size)
    )
    return {
        "size": size,
        "total": db.scalar(select(func.count(User.id)).where(*filters))
        if count
        else None,
        "users": [
            {
                "id": u.id,
                "email": u.email,
                "name": u.name,
                "kind": "Super Admin" if is_admin(u.email) else u.kind,
                "created": u.created,
                "last_login": u.last_login,
                "method": "Google" if u.google else "Email",
            }
            for u in users
        ],
    }
