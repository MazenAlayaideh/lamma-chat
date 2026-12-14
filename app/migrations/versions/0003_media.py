"""Photos and voice notes.

Messages get a kind ("text", "photo" or "voice") and details about the file.
The files themselves go in their own table, so they can be deleted after 24 hours
while the message stays behind as "Photo expired".

Revision ID: 0003
Revises: 0002
"""
from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

NEW_COLUMNS = ["media_type", "media_size", "width", "height", "duration_ms", "waveform", "expires_at"]


def upgrade():
    with op.batch_alter_table("message") as batch:
        # every existing message is a text message
        batch.add_column(sa.Column("kind", sa.String(length=10), nullable=False, server_default="text"))
        batch.add_column(sa.Column("media_type", sa.String(length=40), nullable=True))
        batch.add_column(sa.Column("media_size", sa.Integer(), nullable=True))
        batch.add_column(sa.Column("width", sa.Integer(), nullable=True))
        batch.add_column(sa.Column("height", sa.Integer(), nullable=True))
        batch.add_column(sa.Column("duration_ms", sa.Integer(), nullable=True))
        batch.add_column(sa.Column("waveform", sa.String(length=64), nullable=True))
        batch.add_column(sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True))
        batch.create_index("ix_message_expires_at", ["expires_at"])

    op.create_table(
        "mediafile",
        sa.Column("message_id", sa.Integer(), sa.ForeignKey("message.id", name="fk_mediafile_message_id"), primary_key=True),
        sa.Column("data", sa.LargeBinary(), nullable=False),
    )


def downgrade():
    op.drop_table("mediafile")
    with op.batch_alter_table("message") as batch:
        batch.drop_index("ix_message_expires_at")
        for name in ["kind", *NEW_COLUMNS]:
            batch.drop_column(name)
