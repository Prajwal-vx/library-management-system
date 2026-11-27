"""Add optional contact phone to user account profiles."""
from alembic import op
import sqlalchemy as sa

revision = "0008_account_phone"
down_revision = "0007_book_community_groups"
branch_labels = None
depends_on = None


def upgrade():
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("users")}
    if "phone" not in columns:
        op.add_column("users", sa.Column("phone", sa.String(30), nullable=True))


def downgrade():
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("users")}
    if "phone" in columns:
        op.drop_column("users", "phone")
