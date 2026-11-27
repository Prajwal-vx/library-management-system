"""Enforce non-overlapping active space bookings in SQLite."""
from alembic import op

revision = "0005_study_booking_overlap_guard"
down_revision = "0004_smart_library_modules"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    from app.database import Base
    from app import models
    Base.metadata.create_all(bind=bind, tables=[Base.metadata.tables["saved_books"]])
    if bind.dialect.name != "sqlite":
        return
    bind.exec_driver_sql("""
    CREATE TRIGGER IF NOT EXISTS prevent_space_booking_overlap_insert
    BEFORE INSERT ON space_bookings
    WHEN NEW.status IN ('booked', 'checked_in')
    BEGIN
      SELECT CASE WHEN EXISTS (
        SELECT 1 FROM space_bookings b WHERE b.space_id = NEW.space_id
          AND b.status IN ('booked', 'checked_in')
          AND b.starts_at < NEW.ends_at AND b.ends_at > NEW.starts_at
      ) THEN RAISE(ABORT, 'space booking overlap') END;
    END;
    """)
    bind.exec_driver_sql("""
    CREATE TRIGGER IF NOT EXISTS prevent_space_booking_overlap_update
    BEFORE UPDATE OF space_id, starts_at, ends_at, status ON space_bookings
    WHEN NEW.status IN ('booked', 'checked_in')
    BEGIN
      SELECT CASE WHEN EXISTS (
        SELECT 1 FROM space_bookings b WHERE b.id != NEW.id AND b.space_id = NEW.space_id
          AND b.status IN ('booked', 'checked_in')
          AND b.starts_at < NEW.ends_at AND b.ends_at > NEW.starts_at
      ) THEN RAISE(ABORT, 'space booking overlap') END;
    END;
    """)


def downgrade():
    if op.get_bind().dialect.name == "sqlite":
        op.execute("DROP TRIGGER IF EXISTS prevent_space_booking_overlap_insert")
        op.execute("DROP TRIGGER IF EXISTS prevent_space_booking_overlap_update")
