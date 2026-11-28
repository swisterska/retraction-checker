"""Add a place to store a title the user chose for an uploaded document."""

from datetime import datetime, timezone
from pathlib import Path
import sqlite3

from sqlalchemy import inspect, text


def migrate_document_custom_title(engine) -> tuple[bool, str | None]:
    """Add ``uploaded_documents.custom_title`` if an older database lacks it."""
    columns = {
        column["name"]
        for column in inspect(engine).get_columns("uploaded_documents")
    }
    if "custom_title" in columns:
        return False, None

    database_name = engine.url.database
    backup_path = None
    if database_name and database_name != ":memory:":
        database = Path(database_name).resolve()
        if database.is_file():
            backup_dir = database.parent / "backups"
            backup_dir.mkdir(parents=True, exist_ok=True)
            timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
            backup_path = backup_dir / f"{database.stem}_before_custom_title_{timestamp}.db"
            source = sqlite3.connect(database)
            target = sqlite3.connect(backup_path)
            try:
                source.backup(target)
            finally:
                target.close()
                source.close()

    with engine.begin() as connection:
        current_columns = {
            column["name"]
            for column in inspect(connection).get_columns("uploaded_documents")
        }
        if "custom_title" in current_columns:
            return False, str(backup_path) if backup_path else None
        connection.execute(
            text("ALTER TABLE uploaded_documents ADD COLUMN custom_title VARCHAR(300)")
        )

    return True, str(backup_path) if backup_path else None
