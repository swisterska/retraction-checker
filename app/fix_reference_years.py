"""Correct publication years of saved references using official DOI metadata.

GROBID occasionally reads an article number (for example "BMJ 337:a1924") as
the publication year. New analyses fix this automatically; this script fixes
references that were saved before.

Usage (from the project folder):
    python -m app.fix_reference_years            # show what would change
    python -m app.fix_reference_years --apply    # save the corrections

Only references whose DOI metadata title matches the citation title are
changed. A copy of the database is saved in instance/backups/ before writing.
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
import sqlite3

from app.database import db
from app.main import create_app
from app.models import ExtractedReference
from app.services.doi import normalize_doi
from app.services.doi_identity import (
    MAX_CONCURRENT_DOI_LOOKUPS,
    get_doi_metadata,
    metadata_year,
    titles_match,
)


def _metadata_title(metadata: dict | None) -> str | None:
    if not isinstance(metadata, dict):
        return None
    title = metadata.get("title")
    if isinstance(title, list):
        title = title[0] if title else None
    return title if isinstance(title, str) else None


def find_year_corrections(references, lookup=get_doi_metadata) -> list[tuple]:
    """Return ``(reference, old_year, new_year)`` for references with a wrong year."""
    with_doi = [(ref, normalize_doi(ref.doi)) for ref in references]
    with_doi = [(ref, doi) for ref, doi in with_doi if doi]
    unique = list(dict.fromkeys(doi for _ref, doi in with_doi))
    with ThreadPoolExecutor(max_workers=MAX_CONCURRENT_DOI_LOOKUPS) as executor:
        metadata = dict(zip(unique, executor.map(lookup, unique)))

    corrections = []
    for ref, doi in with_doi:
        record = metadata.get(doi)
        official = metadata_year(record)
        if not official or official == ref.year:
            continue
        if not titles_match(ref.title, _metadata_title(record)):
            continue
        corrections.append((ref, ref.year, official))
    return corrections


def _backup(database_path: str) -> Path | None:
    database = Path(database_path).resolve()
    if not database.is_file():
        return None
    backup_dir = database.parent / "backups"
    backup_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    target_path = backup_dir / f"{database.stem}_before_year_fix_{stamp}.db"
    source, target = sqlite3.connect(database), sqlite3.connect(target_path)
    try:
        source.backup(target)
    finally:
        target.close()
        source.close()
    return target_path


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--apply", action="store_true", help="save the corrections")
    args = parser.parse_args()

    app = create_app()
    with app.app_context():
        references = ExtractedReference.query.filter(ExtractedReference.doi.isnot(None)).all()
        print(f"Checking {len(references)} saved references with a DOI…")
        corrections = find_year_corrections(references)

        for ref, old, new in corrections:
            print(f"  {old} → {new}  {ref.doi}  {(ref.title or '')[:70]}")
        print(f"{len(corrections)} reference(s) with a different official year.")

        if not corrections:
            return
        if not args.apply:
            print("Nothing was changed. Run again with --apply to save these years.")
            return

        backup = _backup(db.engine.url.database or "")
        for ref, _old, new in corrections:
            ref.year = new
        db.session.commit()
        print(f"Saved. Backup of the old database: {backup}")


if __name__ == "__main__":
    main()
