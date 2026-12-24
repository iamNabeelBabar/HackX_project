from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.core.config import settings

url = settings.database_url.replace("postgresql://", "postgresql+psycopg://", 1)
engine = create_engine(
    url,
    pool_pre_ping=True,
    hide_parameters=True,
    connect_args={"connect_timeout": 10, "prepare_threshold": None}
    if url.startswith("postgresql")
    else {},
)
SessionLocal = sessionmaker(engine, expire_on_commit=False)


def database():
    with SessionLocal() as session:
        yield session
