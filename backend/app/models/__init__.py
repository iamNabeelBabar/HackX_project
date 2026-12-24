from datetime import UTC, datetime

from sqlalchemy import JSON, CheckConstraint, DateTime, ForeignKey, MetaData
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def now():
    return datetime.now(UTC)


class Base(DeclarativeBase):
    metadata = MetaData(schema="shadowbyte")


class User(Base):
    __tablename__ = "sb_users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(unique=True)
    name: Mapped[str]
    password_hash: Mapped[str | None]
    google_id: Mapped[str | None] = mapped_column(unique=True)
    kind: Mapped[str] = mapped_column(default="unselected")
    created: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    last_login: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    __table_args__ = (
        CheckConstraint("kind IN ('unselected','individual','organization')"),
    )


class Login(Base):
    __tablename__ = "sb_logins"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey(User.id), index=True)
    token: Mapped[str | None] = mapped_column(unique=True)
    method: Mapped[str]
    created: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    expires: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Challenge(Base):
    __tablename__ = "sb_challenges"
    email: Mapped[str] = mapped_column(primary_key=True)
    purpose: Mapped[str] = mapped_column(primary_key=True)
    digest: Mapped[str]
    expires: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(default=0)


class Organization(Base):
    __tablename__ = "sb_organizations"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey(User.id), unique=True)
    fields: Mapped[dict] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(default="pending", index=True)
    revision: Mapped[int] = mapped_column(default=1)
    submitted: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    reviewed: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reviewer: Mapped[int | None] = mapped_column(ForeignKey(User.id))
    reason: Mapped[str | None]
    __table_args__ = (CheckConstraint("status IN ('pending','approved','rejected')"),)
