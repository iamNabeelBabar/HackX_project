"""published_chat

Revision ID: d81f40cbe721
Revises: c310a0d17a01
Create Date: 2026-12-25 03:01:13.439082

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d81f40cbe721"
down_revision: str | Sequence[str] | None = "c310a0d17a01"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "chat_access",
        sa.Column("chatbot_id", sa.Uuid(), nullable=False),
        sa.Column("subject", sa.String(), nullable=False),
        sa.Column("warnings", sa.Integer(), nullable=False),
        sa.Column("suspended_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("restored_by", sa.Integer(), nullable=True),
        sa.Column("restored_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["chatbot_id"],
            ["shadowbyte.chatbots.id"],
        ),
        sa.ForeignKeyConstraint(
            ["restored_by"],
            ["shadowbyte.sb_users.id"],
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("chatbot_id", "subject", name="uq_chat_access_subject"),
        schema="shadowbyte",
    )
    op.add_column(
        "chat_conversations",
        sa.Column("access_id", sa.Uuid(), nullable=True),
        schema="shadowbyte",
    )
    op.add_column(
        "chat_conversations",
        sa.Column("notify", sa.Boolean(), server_default="0", nullable=False),
        schema="shadowbyte",
    )
    op.alter_column(
        "chat_conversations",
        "participant_id",
        existing_type=sa.INTEGER(),
        nullable=True,
        schema="shadowbyte",
    )
    op.create_index(
        op.f("ix_shadowbyte_chat_conversations_access_id"),
        "chat_conversations",
        ["access_id"],
        unique=False,
        schema="shadowbyte",
    )
    op.create_foreign_key(
        "fk_conversation_access",
        "chat_conversations",
        "chat_access",
        ["access_id"],
        ["id"],
        source_schema="shadowbyte",
        referent_schema="shadowbyte",
    )
    op.add_column(
        "chatbots",
        sa.Column("public_id", sa.Uuid(), nullable=True),
        schema="shadowbyte",
    )
    op.create_unique_constraint(
        "uq_chatbot_public_id", "chatbots", ["public_id"], schema="shadowbyte"
    )
    op.add_column(
        "unanswered_questions",
        sa.Column("edited_question", sa.String(), nullable=True),
        schema="shadowbyte",
    )
    op.add_column(
        "unanswered_questions",
        sa.Column("answer", sa.String(), nullable=True),
        schema="shadowbyte",
    )
    op.add_column(
        "unanswered_questions",
        sa.Column("handled_by", sa.Integer(), nullable=True),
        schema="shadowbyte",
    )
    op.add_column(
        "unanswered_questions",
        sa.Column("source_id", sa.Uuid(), nullable=True),
        schema="shadowbyte",
    )
    op.add_column(
        "unanswered_questions",
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        schema="shadowbyte",
    )
    op.create_index(
        op.f("ix_shadowbyte_unanswered_questions_source_id"),
        "unanswered_questions",
        ["source_id"],
        unique=False,
        schema="shadowbyte",
    )
    op.create_foreign_key(
        "fk_gap_handler",
        "unanswered_questions",
        "sb_users",
        ["handled_by"],
        ["id"],
        source_schema="shadowbyte",
        referent_schema="shadowbyte",
    )
    op.create_foreign_key(
        "fk_gap_source",
        "unanswered_questions",
        "knowledge_sources",
        ["source_id"],
        ["id"],
        source_schema="shadowbyte",
        referent_schema="shadowbyte",
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(
        "fk_gap_source", "unanswered_questions", schema="shadowbyte", type_="foreignkey"
    )
    op.drop_constraint(
        "fk_gap_handler",
        "unanswered_questions",
        schema="shadowbyte",
        type_="foreignkey",
    )
    op.drop_index(
        op.f("ix_shadowbyte_unanswered_questions_source_id"),
        table_name="unanswered_questions",
        schema="shadowbyte",
    )
    op.drop_column("unanswered_questions", "resolved_at", schema="shadowbyte")
    op.drop_column("unanswered_questions", "source_id", schema="shadowbyte")
    op.drop_column("unanswered_questions", "handled_by", schema="shadowbyte")
    op.drop_column("unanswered_questions", "answer", schema="shadowbyte")
    op.drop_column("unanswered_questions", "edited_question", schema="shadowbyte")
    op.drop_constraint(
        "uq_chatbot_public_id", "chatbots", schema="shadowbyte", type_="unique"
    )
    op.drop_column("chatbots", "public_id", schema="shadowbyte")
    op.drop_constraint(
        "fk_conversation_access",
        "chat_conversations",
        schema="shadowbyte",
        type_="foreignkey",
    )
    op.drop_index(
        op.f("ix_shadowbyte_chat_conversations_access_id"),
        table_name="chat_conversations",
        schema="shadowbyte",
    )
    op.alter_column(
        "chat_conversations",
        "participant_id",
        existing_type=sa.INTEGER(),
        nullable=False,
        schema="shadowbyte",
    )
    op.drop_column("chat_conversations", "notify", schema="shadowbyte")
    op.drop_column("chat_conversations", "access_id", schema="shadowbyte")
    op.drop_table("chat_access", schema="shadowbyte")
