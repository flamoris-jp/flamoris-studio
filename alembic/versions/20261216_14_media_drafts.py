"""Owner-scoped Studio media presets and immutable draft snapshots."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision = "20261216_14"
down_revision = "20261012_13"


def upgrade():
    op.create_table("media_drafts",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("owner", UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("kind", sa.String(8), nullable=False),
        sa.Column("values_json", JSONB, nullable=False),
        sa.Column("claimed", sa.Boolean, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))


def downgrade():
    op.drop_table("media_drafts")
