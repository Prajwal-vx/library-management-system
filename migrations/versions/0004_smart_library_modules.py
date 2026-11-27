"""Add reading, study, discovery support, community, and copy inspections."""
from alembic import op
import sqlalchemy as sa

revision = "0004_smart_library_modules"
down_revision = "0003_payments_and_audit"
branch_labels = None
depends_on = None


def upgrade():
    from app.database import Base
    from app import models
    bind = op.get_bind()
    if "delivery_status" not in {column["name"] for column in sa.inspect(bind).get_columns("notifications_log")}:
        op.add_column("notifications_log", sa.Column("delivery_status", sa.String(20), nullable=False, server_default="stored"))
    names = (
        "reading_profiles", "reading_notes", "saved_books", "study_spaces", "space_bookings",
        "book_requests", "book_request_support", "book_reviews", "content_reports",
        "notification_preferences", "copy_inspections", "discussion_groups",
        "discussion_memberships", "discussion_posts", "discussion_comments", "discussion_content_reports",
    )
    Base.metadata.create_all(bind=op.get_bind(), tables=[Base.metadata.tables[name] for name in names])


def downgrade():
    from app.database import Base
    names = (
        "copy_inspections", "notification_preferences", "content_reports", "book_reviews",
        "book_request_support", "book_requests", "space_bookings", "study_spaces",
        "discussion_content_reports", "discussion_comments", "discussion_posts", "discussion_memberships",
        "discussion_groups", "saved_books", "reading_notes", "reading_profiles",
    )
    for name in names:
        Base.metadata.tables[name].drop(op.get_bind(), checkfirst=True)
    if "delivery_status" in {column["name"] for column in sa.inspect(op.get_bind()).get_columns("notifications_log")}:
        op.drop_column("notifications_log", "delivery_status")
