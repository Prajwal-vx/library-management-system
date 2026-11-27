"""Record fine receipts and operational audit events."""
from alembic import op
import sqlalchemy as sa

revision = "0003_payments_and_audit"
down_revision = "0002_revoked_tokens"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("payments"):
        op.create_table(
            "payments",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("fine_id", sa.Integer(), sa.ForeignKey("fines.id"), nullable=False),
            sa.Column("amount", sa.Float(), nullable=False),
            sa.Column("method", sa.String(30), nullable=False, server_default="in_person"),
            sa.Column("reference", sa.String(120), nullable=True),
            sa.Column("received_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("recorded_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_payments_fine_id", "payments", ["fine_id"])
    if not inspector.has_table("audit_logs"):
        op.create_table(
            "audit_logs",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("actor_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
            sa.Column("action", sa.String(80), nullable=False),
            sa.Column("entity_type", sa.String(80), nullable=False),
            sa.Column("entity_id", sa.String(80), nullable=False),
            sa.Column("details", sa.Text(), nullable=False, server_default="{}"),
            sa.Column("created_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_audit_logs_actor_id", "audit_logs", ["actor_id"])
        op.create_index("ix_audit_logs_action", "audit_logs", ["action"])
        op.create_index("ix_audit_logs_created_at", "audit_logs", ["created_at"])


def downgrade():
    op.drop_table("audit_logs")
    op.drop_table("payments")
