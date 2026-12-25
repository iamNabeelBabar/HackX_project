from alembic import context

from app.db.session import engine
from app.models import (
    Base,
    chat,  # noqa: F401 - register conversation tables
    knowledge,  # noqa: F401 - register knowledge tables
)

with engine.connect() as connection:
    from sqlalchemy.schema import CreateSchema

    connection.execute(CreateSchema("shadowbyte", if_not_exists=True))
    connection.commit()
    context.configure(
        include_schemas=True,
        include_name=lambda name, kind, parents: (
            kind != "schema" or name == "shadowbyte"
        ),
        version_table_schema="shadowbyte",
        connection=connection,
        target_metadata=Base.metadata,
        version_table="sb_migrations",
    )
    with context.begin_transaction():
        context.run_migrations()
