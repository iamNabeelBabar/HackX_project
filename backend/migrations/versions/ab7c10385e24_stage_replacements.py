"""Stage replacement settings and embedding batches until indexing succeeds."""

import sqlalchemy as sa
from alembic import op

revision = "ab7c10385e24"
down_revision = "78f1894aadfd"


def upgrade():
    op.add_column(
        "knowledge_versions",
        sa.Column("pending_metadata", sa.JSON(), nullable=True),
        schema="shadowbyte",
    )
    op.add_column(
        "knowledge_chunks",
        sa.Column("pending_embedding", sa.LargeBinary(), nullable=True),
        schema="shadowbyte",
    )


def downgrade():
    op.drop_column("knowledge_chunks", "pending_embedding", schema="shadowbyte")
    op.drop_column("knowledge_versions", "pending_metadata", schema="shadowbyte")
