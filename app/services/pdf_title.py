"""Read a paper title from PDF metadata without interrupting its analysis."""

import logging

from pypdf import PdfReader


logger = logging.getLogger(__name__)


def extract_document_title(pdf_path: str) -> str | None:
    """Return the PDF's embedded title, or ``None`` when it is unavailable."""
    try:
        metadata = PdfReader(pdf_path, strict=False).metadata
        title = str(metadata.title).strip() if metadata and metadata.title else ""
    except Exception:
        logger.info("Could not read title metadata from PDF: %s", pdf_path, exc_info=True)
        return None

    if not title or title.casefold() in {"untitled", "unknown"}:
        return None
    return title[:500]
