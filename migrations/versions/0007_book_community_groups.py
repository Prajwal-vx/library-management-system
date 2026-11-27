"""Add moderated book discussion groups and content reports."""
from alembic import op

revision = "0007_book_community_groups"
down_revision = "0006_title_reading_level"
branch_labels = None
depends_on = None


def upgrade():
    from app.database import Base
    from app import models
    names = ("discussion_groups", "discussion_memberships", "discussion_posts",
             "discussion_comments", "discussion_content_reports")
    Base.metadata.create_all(bind=op.get_bind(), tables=[Base.metadata.tables[name] for name in names])


def downgrade():
    from app.database import Base
    names = ("discussion_content_reports", "discussion_comments", "discussion_posts",
             "discussion_memberships", "discussion_groups")
    for name in names:
        Base.metadata.tables[name].drop(op.get_bind(), checkfirst=True)
