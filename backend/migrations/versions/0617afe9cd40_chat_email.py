"""Email permissions for registered and future visitors."""

import sqlalchemy as sa
from alembic import op

revision = "0617afe9cd40"
down_revision = "5cd40ea56982"
branch_labels = None
depends_on = None

table = "chat_access_requests"


def upgrade():
    op.add_column(table, sa.Column("email", sa.String()), schema="shadowbyte")
    op.execute(
        "UPDATE shadowbyte.chat_access_requests r SET email=lower(u.email) FROM shadowbyte.sb_users u WHERE u.id=r.user_id"
    )
    op.alter_column(table, "email", nullable=False, schema="shadowbyte")
    op.alter_column(table, "user_id", nullable=True, schema="shadowbyte")
    op.create_unique_constraint(
        "uq_chat_email", table, ["chatbot_id", "email"], schema="shadowbyte"
    )


def downgrade():
    op.execute(
        "UPDATE shadowbyte.chat_access_requests r SET user_id=u.id FROM shadowbyte.sb_users u WHERE u.email=r.email AND r.user_id IS NULL"
    )
    # Refuse to discard permissions for people who have not registered yet.
    op.alter_column(table, "user_id", nullable=False, schema="shadowbyte")
    op.drop_constraint("uq_chat_email", table, type_="unique", schema="shadowbyte")
    op.drop_column(table, "email", schema="shadowbyte")
