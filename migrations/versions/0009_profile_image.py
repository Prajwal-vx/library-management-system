"""Add private profile image references to user accounts."""
from alembic import op
import sqlalchemy as sa

revision = "0009_profile_image"
down_revision = "0008_account_phone"
branch_labels = None
depends_on = None


def upgrade():
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("users")}
    if "profile_image_name" not in columns:
        op.add_column("users", sa.Column("profile_image_name", sa.String(80), nullable=True))


def downgrade():
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("users")}
    if "profile_image_name" in columns:
        op.drop_column("users", "profile_image_name")
