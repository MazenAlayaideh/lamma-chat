"""Private chats and groups.

Adds conversations and their members, puts every existing message into one
family group with everyone in it, and lets each person save their time zone and city.

Revision ID: 0002
Revises: 0001
"""
from datetime import datetime, timezone

from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("user") as batch:
        batch.add_column(sa.Column("timezone", sa.String(length=64), nullable=True))
        batch.add_column(sa.Column("city", sa.String(length=40), nullable=True))

    op.create_table(
        "conversation",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("kind", sa.String(length=10), nullable=False),
        sa.Column("title", sa.String(length=60), nullable=True),
        sa.Column("direct_key", sa.String(length=40), nullable=True),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("user.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("direct_key"),
    )
    op.create_table(
        "member",
        sa.Column("conversation_id", sa.Integer(), sa.ForeignKey("conversation.id"), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("user.id"), primary_key=True),
        sa.Column("joined_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_read_id", sa.Integer(), nullable=False),
    )
    op.create_index("ix_member_user_id", "member", ["user_id"])

    with op.batch_alter_table("message") as batch:
        batch.add_column(sa.Column("conversation_id", sa.Integer(), nullable=True))

    # Existing data: everyone goes into one family group, with the old messages in it
    conn = op.get_bind()
    users = conn.execute(sa.text('SELECT id FROM "user" ORDER BY id')).scalars().all()
    if users:
        now = datetime.now(timezone.utc)
        conversation = sa.table("conversation", sa.column("kind"), sa.column("title"),
                                sa.column("created_by"), sa.column("created_at"))
        conn.execute(conversation.insert().values(kind="group", title="العيلة", created_by=users[0], created_at=now))
        family_id = conn.execute(sa.text("SELECT max(id) FROM conversation")).scalar()
        newest = conn.execute(sa.text("SELECT max(id) FROM message")).scalar() or 0
        member = sa.table("member", sa.column("conversation_id"), sa.column("user_id"),
                          sa.column("joined_at"), sa.column("last_read_id"))
        conn.execute(member.insert(), [
            {"conversation_id": family_id, "user_id": u, "joined_at": now, "last_read_id": newest} for u in users
        ])
        conn.execute(sa.text("UPDATE message SET conversation_id = :c"), {"c": family_id})

    with op.batch_alter_table("message") as batch:
        batch.alter_column("conversation_id", existing_type=sa.Integer(), nullable=False)
        batch.create_foreign_key("fk_message_conversation_id", "conversation", ["conversation_id"], ["id"])
        batch.create_index("ix_message_conversation_id", ["conversation_id"])


def downgrade():
    with op.batch_alter_table("message") as batch:
        batch.drop_index("ix_message_conversation_id")
        batch.drop_constraint("fk_message_conversation_id", type_="foreignkey")
        batch.drop_column("conversation_id")
    op.drop_index("ix_member_user_id", table_name="member")
    op.drop_table("member")
    op.drop_table("conversation")
    with op.batch_alter_table("user") as batch:
        batch.drop_column("city")
        batch.drop_column("timezone")
