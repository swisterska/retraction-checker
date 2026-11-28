"""Find a readable title for every analyzed document.

The title shown in the document list comes from, in order:

1. a title the user typed in (stored as ``custom_title``),
2. the title found when the PDF was analyzed (``document_title``), taken from
   the PDF metadata or, when that is missing, from GROBID's header extraction,
3. a cleaned-up version of the file name.
"""

from __future__ import annotations

import logging
import os
from pathlib import Path
import re

import requests
from lxml import etree

from app.services.pdf_title import extract_document_title


logger = logging.getLogger(__name__)

MAX_TITLE_LENGTH = 300

GROBID_HEADER_URL = os.getenv(
    "GROBID_HEADER_URL",
    f"{os.getenv('GROBID_URL', 'http://localhost:8070/api/processReferences').rsplit('/', 1)[0]}"
    "/processHeaderDocument",
)
GROBID_HEADER_TIMEOUT = float(os.getenv("GROBID_HEADER_TIMEOUT", "30"))

TEI_NS = {"tei": "http://www.tei-c.org/ns/1.0"}

# Metadata titles that are really file or program names, not paper titles.
_FILE_LIKE_TITLE = re.compile(
    r"(\.(pdf|docx?|odt|rtf|tex|pages)$)|^microsoft (word|powerpoint)\b|^untitled\b",
    re.IGNORECASE,
)


def _compact(value: str) -> str:
    return re.sub(r"[^0-9a-z]+", "", value.casefold())


def title_from_filename(filename: str | None) -> str:
    """Turn ``Smith_2020-deep-learning_v2.pdf`` into ``Smith 2020 deep learning v2``."""
    stem = Path(filename or "").stem
    text = re.sub(r"[_\-.]+", " ", stem)
    text = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", text)  # camelCase → camel Case
    text = " ".join(text.split())
    if not text:
        return "Untitled document"
    return text[0].upper() + text[1:]


def looks_like_real_title(title: str | None, filename: str | None = None) -> bool:
    """Reject empty titles and titles that only repeat the file or program name."""
    if not title or len(title.strip()) < 4:
        return False
    if _FILE_LIKE_TITLE.search(title.strip()):
        return False
    if filename and _compact(title) == _compact(Path(filename).stem):
        return False
    # A single word with no spaces is usually a file name ("testychat").
    return " " in title.strip()


def extract_header_title(pdf_path: str) -> str | None:
    """Ask GROBID for the title on the first page; ``None`` if unavailable."""
    try:
        with open(pdf_path, "rb") as pdf_file:
            response = requests.post(
                GROBID_HEADER_URL,
                files={"input": pdf_file},
                timeout=GROBID_HEADER_TIMEOUT,
            )
        response.raise_for_status()
        root = etree.fromstring(response.content)
    except (OSError, requests.RequestException, etree.XMLSyntaxError, ValueError):
        logger.info("GROBID header title unavailable for %s", Path(pdf_path).name, exc_info=True)
        return None

    for path in (
        ".//tei:titleStmt/tei:title",
        ".//tei:analytic/tei:title[@type='main']",
        ".//tei:analytic/tei:title",
    ):
        node = root.find(path, TEI_NS)
        if node is not None:
            title = " ".join("".join(node.itertext()).split())
            if title:
                return title[:500]
    return None


def detect_document_title(pdf_path: str, filename: str | None = None) -> str | None:
    """Return the best title found inside a PDF, or ``None``.

    The PDF metadata is tried first. When it is missing or only repeats the
    file name, GROBID reads the title from the first page.
    """
    filename = filename or Path(pdf_path).name
    metadata_title = extract_document_title(pdf_path)
    if looks_like_real_title(metadata_title, filename):
        return metadata_title

    header_title = extract_header_title(pdf_path)
    if looks_like_real_title(header_title, filename):
        return header_title
    return None


def display_title(document) -> str:
    """The title shown to the user for an uploaded document."""
    custom = (getattr(document, "custom_title", None) or "").strip()
    if custom:
        return custom
    extracted = getattr(document, "document_title", None)
    filename = getattr(document, "filename", None)
    if looks_like_real_title(extracted, filename):
        return extracted.strip()
    return title_from_filename(filename)
