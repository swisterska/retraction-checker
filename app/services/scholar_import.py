"""Read Google Scholar CSV exports and match their titles to uploaded PDFs.

An author can export the publication list from their Google Scholar profile
as a CSV file. The file has no DOIs or PDFs, only bibliographic fields such as
authors, title, venue and year, so the title is the only reliable link between
a Scholar entry and a PDF the user uploaded to the Retraction Checker.
"""

from __future__ import annotations

import csv
from difflib import SequenceMatcher
import io
from pathlib import Path
import re
import unicodedata


MAX_CSV_BYTES = 2 * 1024 * 1024
MAX_PUBLICATIONS = 2000

# Titles this similar (0-1) are treated as the same paper.
TITLE_MATCH_THRESHOLD = 0.93
# A shorter title contained in a longer one counts only if it is this long.
MIN_CONTAINED_TITLE_LENGTH = 25

# Scholar writes English headers; a few translations are accepted as well.
TITLE_HEADERS = {"title", "tytul", "titel", "titre", "titulo", "titolo"}
AUTHOR_HEADERS = {"authors", "author", "autorzy", "autor", "autoren", "auteurs", "autores", "autori"}
PUBLICATION_HEADERS = {"publication", "journal", "source", "czasopismo", "publikacja", "zeitschrift"}
YEAR_HEADERS = {"year", "rok", "jahr", "annee", "ano", "anno"}


class ScholarCsvError(ValueError):
    """Raised when an uploaded file is not a usable Google Scholar CSV export."""

    def __init__(self, code: str, message: str, status_code: int = 400):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


# Letters that Unicode does not split into a base letter and an accent.
_SPECIAL_LETTERS = str.maketrans({
    "ł": "l", "Ł": "L", "ø": "o", "Ø": "O", "đ": "d", "Đ": "D",
    "ß": "ss", "æ": "ae", "Æ": "AE", "œ": "oe", "Œ": "OE",
})


def _strip_accents(value: str) -> str:
    decomposed = unicodedata.normalize("NFKD", value.translate(_SPECIAL_LETTERS))
    return "".join(char for char in decomposed if not unicodedata.combining(char))


def normalize_title(value: str | None) -> str:
    """Return a comparable form of a title: lower case, no accents or punctuation."""
    if not value:
        return ""
    text = _strip_accents(str(value)).casefold()
    text = re.sub(r"[^0-9a-z]+", " ", text)
    return " ".join(text.split())


def _normalize_header(value: str | None) -> str:
    return normalize_title(value).replace(" ", "")


def title_similarity(left: str, right: str) -> float:
    """Return how similar two normalized titles are, from 0 to 1."""
    if not left or not right:
        return 0.0
    if left == right:
        return 1.0
    # "Study 2020" and "Study 2021" are different papers, however similar.
    if set(re.findall(r"\d+", left)) != set(re.findall(r"\d+", right)):
        return 0.0

    shorter, longer = sorted((left, right), key=len)
    if len(shorter) >= MIN_CONTAINED_TITLE_LENGTH and shorter in longer:
        return 0.95

    matcher = SequenceMatcher(None, left, right, autojunk=False)
    # Cheap upper bounds first, so most non-matching pairs stop early.
    if matcher.real_quick_ratio() < TITLE_MATCH_THRESHOLD:
        return 0.0
    if matcher.quick_ratio() < TITLE_MATCH_THRESHOLD:
        return 0.0
    return matcher.ratio()


def _decode(raw: bytes) -> str:
    for encoding in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise ScholarCsvError("INVALID_SCHOLAR_CSV", "The CSV file could not be read.")


def _parse_year(value: str | None) -> int | None:
    match = re.search(r"\b(1[5-9]\d{2}|20\d{2}|21\d{2})\b", value or "")
    return int(match.group(1)) if match else None


def _find_column(fieldnames: list[str], accepted: set[str]) -> str | None:
    for name in fieldnames:
        if _normalize_header(name) in accepted:
            return name
    return None


def parse_scholar_csv(raw: bytes) -> list[dict]:
    """Return unique publications from a Google Scholar CSV export.

    Each publication is a dict with ``title``, ``normalized_title``,
    ``authors``, ``publication`` and ``year``. Rows without a title and
    repeated titles are skipped.

    Raises:
        ScholarCsvError: If the file is empty, too large, or has no title column.
    """
    if not raw or not raw.strip():
        raise ScholarCsvError("EMPTY_SCHOLAR_CSV", "The CSV file is empty.")
    if len(raw) > MAX_CSV_BYTES:
        raise ScholarCsvError(
            "SCHOLAR_CSV_TOO_LARGE",
            "The CSV file is larger than 2 MB. Export fewer publications at a time.",
            413,
        )

    text = _decode(raw)
    sample = text[:4096]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel

    reader = csv.DictReader(io.StringIO(text), dialect=dialect)
    fieldnames = [name for name in (reader.fieldnames or []) if name]
    title_column = _find_column(fieldnames, TITLE_HEADERS)
    if title_column is None:
        raise ScholarCsvError(
            "INVALID_SCHOLAR_CSV",
            "This does not look like a Google Scholar export: no “Title” column was found.",
        )
    author_column = _find_column(fieldnames, AUTHOR_HEADERS)
    publication_column = _find_column(fieldnames, PUBLICATION_HEADERS)
    year_column = _find_column(fieldnames, YEAR_HEADERS)

    publications: list[dict] = []
    seen: set[str] = set()
    try:
        for row in reader:
            title = " ".join((row.get(title_column) or "").split())
            normalized = normalize_title(title)
            if not normalized or normalized in seen:
                continue
            seen.add(normalized)

            authors = " ".join((row.get(author_column) or "").split()) if author_column else ""
            publication = " ".join((row.get(publication_column) or "").split()) if publication_column else ""
            publications.append({
                "title": title[:500],
                "normalized_title": normalized[:500],
                "authors": authors or None,
                "publication": publication[:500] or None,
                "year": _parse_year(row.get(year_column)) if year_column else None,
            })
            if len(publications) > MAX_PUBLICATIONS:
                raise ScholarCsvError(
                    "SCHOLAR_CSV_TOO_LARGE",
                    f"The CSV file has more than {MAX_PUBLICATIONS} publications.",
                    413,
                )
    except csv.Error as error:
        raise ScholarCsvError("INVALID_SCHOLAR_CSV", "The CSV file could not be read.") from error

    if not publications:
        raise ScholarCsvError("EMPTY_SCHOLAR_CSV", "No publication titles were found in the CSV file.")
    return publications


def document_title_keys(document) -> list[tuple[str, str]]:
    """Return the normalized titles a document can be matched by.

    Uses the title embedded in the PDF and the file name, because many people
    name their PDFs after the paper.
    """
    keys = []
    title = normalize_title(getattr(document, "document_title", None))
    if title:
        keys.append(("title", title))
    stem = normalize_title(Path(getattr(document, "filename", "") or "").stem)
    if stem and stem != title:
        keys.append(("filename", stem))
    return keys


def match_publications_to_documents(publications, documents, reserved_document_ids=()):
    """Pair Scholar publications with uploaded documents by title.

    Every document is used at most once, and the most similar pairs are
    chosen first. Documents in ``reserved_document_ids`` are already linked
    explicitly and are skipped.

    Returns:
        dict: ``publication.id -> (document, method)`` where method is
        ``"title"`` or ``"filename"``.
    """
    reserved = set(reserved_document_ids)
    candidates = []
    document_keys = [
        (document, document_title_keys(document))
        for document in documents
        if document.id not in reserved
    ]

    for publication in publications:
        target = publication.normalized_title
        for document, keys in document_keys:
            best_score, best_method = 0.0, None
            for method, key in keys:
                score = title_similarity(target, key)
                if score > best_score:
                    best_score, best_method = score, method
            if best_score >= TITLE_MATCH_THRESHOLD:
                candidates.append((best_score, publication.id, document.id, document, best_method))

    candidates.sort(key=lambda item: item[0], reverse=True)
    matches = {}
    used_documents = set()
    for _score, publication_id, document_id, document, method in candidates:
        if publication_id in matches or document_id in used_documents:
            continue
        matches[publication_id] = (document, method)
        used_documents.add(document_id)
    return matches


# How many pages are searched for the title of an uploaded PDF.
TITLE_SEARCH_PAGES = 2
# Share of a title's longer words that must appear on those pages.
TITLE_WORD_COVERAGE = 0.9


def _significant_words(normalized: str) -> set[str]:
    return {word for word in normalized.split() if len(word) >= 4}


def check_pdf_title(stream, expected_title: str, filename: str | None = None) -> dict:
    """Check whether an uploaded PDF looks like the paper with ``expected_title``.

    The title is looked for in the PDF's metadata, in its file name and in the
    text of the first pages. Text is compared without spaces, so titles that
    wrap over several lines or lose a hyphen ("Gram-negative" → "Gramnegative")
    are still found.

    The stream position is restored before returning.

    Returns:
        dict: ``matches`` (bool or ``None`` when the PDF could not be read),
        ``method`` (``"metadata"``, ``"filename"``, ``"text"`` or ``None``) and
        ``detected_title`` (the title from the PDF metadata, if any).
    """
    from pypdf import PdfReader

    expected = normalize_title(expected_title)
    result = {"matches": None, "method": None, "detected_title": None}
    if not expected:
        return result

    start = stream.tell()
    try:
        reader = PdfReader(stream, strict=False)
        if reader.is_encrypted:
            return result

        metadata = reader.metadata
        metadata_title = str(metadata.title).strip() if metadata and metadata.title else ""
        if metadata_title.casefold() not in {"", "untitled", "unknown"}:
            result["detected_title"] = metadata_title[:500]
            if title_similarity(expected, normalize_title(metadata_title)) >= TITLE_MATCH_THRESHOLD:
                return {**result, "matches": True, "method": "metadata"}

        if filename:
            stem = normalize_title(Path(filename).stem)
            if title_similarity(expected, stem) >= TITLE_MATCH_THRESHOLD:
                return {**result, "matches": True, "method": "filename"}

        text = " ".join(
            page.extract_text() or ""
            for page in list(reader.pages)[:TITLE_SEARCH_PAGES]
        )
    except Exception:
        return result
    finally:
        stream.seek(start)

    page_text = normalize_title(text)
    if expected.replace(" ", "") in page_text.replace(" ", ""):
        return {**result, "matches": True, "method": "text"}

    title_words = _significant_words(expected)
    if title_words:
        page_words = set(page_text.split())
        coverage = len(title_words & page_words) / len(title_words)
        if coverage >= TITLE_WORD_COVERAGE:
            return {**result, "matches": True, "method": "text"}

    return {**result, "matches": False}
