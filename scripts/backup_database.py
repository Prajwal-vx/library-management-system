"""Create a consistent, integrity-checked SQLite database backup."""
import argparse
from datetime import datetime, timezone
from pathlib import Path
import sqlite3

from sqlalchemy.engine import make_url

from app.config import settings


def integrity_check(connection: sqlite3.Connection) -> None:
    result = connection.execute("PRAGMA integrity_check").fetchone()
    if not result or result[0] != "ok":
        raise RuntimeError(f"SQLite integrity check failed: {result[0] if result else 'no result'}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Back up the configured SQLite library database.")
    parser.add_argument("--output", type=Path, help="Backup filename (default: backups/library-<UTC timestamp>.sqlite3)")
    args = parser.parse_args()

    url = make_url(settings.database_url)
    if url.get_backend_name() != "sqlite" or not url.database or url.database == ":memory:":
        raise SystemExit("This backup command supports file-based SQLite only. For PostgreSQL, schedule pg_dump and test restores.")
    source_path = Path(url.database)
    if not source_path.is_absolute():
        source_path = Path.cwd() / source_path
    source_path = source_path.resolve()
    if not source_path.is_file():
        raise SystemExit(f"Database file does not exist: {source_path}")

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    destination = args.output or Path("backups") / f"library-{stamp}.sqlite3"
    if not destination.is_absolute():
        destination = Path.cwd() / destination
    destination = destination.resolve()
    if destination == source_path:
        raise SystemExit("Backup destination must differ from the live database file.")
    if destination.exists():
        raise SystemExit(f"Backup already exists; refusing to overwrite it: {destination}")
    destination.parent.mkdir(parents=True, exist_ok=True)

    try:
        with sqlite3.connect(str(source_path), timeout=30) as source:
            integrity_check(source)
            with sqlite3.connect(str(destination)) as backup:
                source.backup(backup)
                integrity_check(backup)
    except Exception:
        destination.unlink(missing_ok=True)
        raise
    print(f"Backup created and verified: {destination} ({destination.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
