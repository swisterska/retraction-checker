import sqlite3
from pathlib import Path

from sqlalchemy import create_engine, text

from app.migrations.document_title import migrate_document_title


def test_document_title_migration_adds_nullable_column_and_backup(tmp_path):
    database_path = tmp_path / "legacy_documents.db"
    with sqlite3.connect(database_path) as connection:
        connection.executescript(
            """
            CREATE TABLE uploaded_documents (
                id INTEGER PRIMARY KEY,
                filename VARCHAR(255) NOT NULL
            );
            INSERT INTO uploaded_documents VALUES (1, 'paper.pdf');
            """
        )

    engine = create_engine(f"sqlite:///{database_path}")
    migrated, backup_path = migrate_document_title(engine)

    assert migrated is True
    assert backup_path is not None
    assert Path(backup_path).is_file()
    with engine.connect() as connection:
        title = connection.execute(text(
            "SELECT document_title FROM uploaded_documents WHERE id = 1"
        )).scalar_one()
    assert title is None
    assert migrate_document_title(engine) == (False, None)
