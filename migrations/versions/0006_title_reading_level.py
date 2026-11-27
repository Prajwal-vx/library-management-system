"""Add catalog reading-level metadata for recommendations."""
from alembic import op
import sqlalchemy as sa

revision = "0006_title_reading_level"
down_revision = "0005_study_booking_overlap_guard"
branch_labels = None
depends_on = None


def upgrade():
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("titles")}
    if "reading_level" not in columns:
        op.add_column("titles", sa.Column("reading_level", sa.String(30), nullable=False, server_default="all_levels"))


def downgrade():
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("titles")}
    if "reading_level" in columns:
        op.drop_column("titles", "reading_level")
