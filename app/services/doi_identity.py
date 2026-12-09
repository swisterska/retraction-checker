"""Resolve DOI metadata and compare it with the extracted citation."""

from concurrent.futures import ThreadPoolExecutor
from difflib import SequenceMatcher
import logging
import os
import re
import time
import unicodedata
from urllib.parse import quote

import requests

from app.services.doi import normalize_doi


logger = logging.getLogger(__name__)
DOI_RESOLVER_URL = "https://doi.org/"
# (connect, read) time limits in seconds. doi.org redirects to the registration
# agency (usually Crossref), which can be slow when many requests are sent.
DOI_METADATA_TIMEOUT = (5, 20)
DOI_METADATA_RETRY_ATTEMPTS = int(os.getenv("DOI_METADATA_RETRY_ATTEMPTS", "3"))
DOI_METADATA_RETRY_BACKOFF_SECONDS = float(
    os.getenv("DOI_METADATA_RETRY_BACKOFF_SECONDS", "1.0")
)
# Temporary problems worth another attempt: rate limiting and server errors.
DOI_METADATA_RETRY_STATUSES = {429, 500, 502, 503, 504}
_CONTACT_EMAIL = os.getenv("DOI_CONTACT_EMAIL") or os.getenv("NCBI_EMAIL")
DOI_METADATA_USER_AGENT = "RetractionChecker/1.0" + (
    f" (mailto:{_CONTACT_EMAIL})" if _CONTACT_EMAIL else ""
)
DOI_METADATA_ACCEPT = "application/vnd.citationstyles.csl+json"
# Few parallel requests: with more, doi.org/Crossref start refusing requests
# (HTTP 429) when a document has about 200 references.
MAX_CONCURRENT_DOI_LOOKUPS = int(os.getenv("MAX_CONCURRENT_DOI_LOOKUPS", "2"))
# Longest pause accepted from a Retry-After header, in seconds.
DOI_METADATA_MAX_RETRY_AFTER_SECONDS = 30.0
# Pause between requests in the second, sequential round for failed DOIs.
DOI_METADATA_SECOND_PASS_PAUSE_SECONDS = float(
    os.getenv("DOI_METADATA_SECOND_PASS_PAUSE_SECONDS", "0.5")
)
EDITORIAL_TITLE_PREFIX = re.compile(
    # Publishers mark the title of a retracted or corrected article in different
    # ways, e.g. "Retracted:", "RETRACTED ARTICLE:" (Taylor & Francis, Springer)
    # or "Retraction Note:". Longer forms come first so they are removed whole.
    r"^(?:retracted article|retracted|retraction(?: notice| note)?|"
    r"withdrawn(?: article)?|expression of concern|correction|erratum|corrigendum)"
    r"\s*:\s*",
    re.IGNORECASE,
)


def _normalize_title(value: str | None) -> str:
    if not isinstance(value, str):
        return ""
    value = unicodedata.normalize("NFKC", value).casefold()
    return " ".join(re.sub(r"[^\w]+", " ", value).split())


def _title_variants(value: str | None) -> set[str]:
    normalized = _normalize_title(value)
    if not normalized or not isinstance(value, str):
        return {normalized} if normalized else set()
    editorial_prefix_match = EDITORIAL_TITLE_PREFIX.match(
        unicodedata.normalize("NFKC", value).strip()
    )
    if not editorial_prefix_match:
        return {normalized}
    without_prefix = value[editorial_prefix_match.end():]
    return {normalized, _normalize_title(without_prefix)}


def titles_match(citation_title: str | None, metadata_title: str | None) -> bool:
    """Return true only when normalized citation titles are very similar."""
    citation_variants = _title_variants(citation_title)
    metadata_variants = _title_variants(metadata_title)
    if not citation_variants or not metadata_variants:
        return False
    for citation in citation_variants:
        for metadata in metadata_variants:
            if citation == metadata:
                return True
            citation_tokens = set(citation.split())
            metadata_tokens = set(metadata.split())
            overlap = len(citation_tokens & metadata_tokens) / max(
                len(citation_tokens), len(metadata_tokens)
            )
            similarity = SequenceMatcher(None, citation, metadata).ratio()
            if similarity >= 0.9 and overlap >= 0.9:
                return True
    return False


def _first_surname(authors) -> str | None:
    if not authors:
        return None
    first = authors[0] if isinstance(authors, list) else str(authors).split(",", 1)[0]
    if isinstance(first, dict):
        first = first.get("family") or first.get("name")
    if not isinstance(first, str):
        return None
    words = _normalize_title(first).split()
    if not words:
        return None
    if len(words) > 1 and len(words[-1]) == 1:
        return words[0]
    return words[-1]


def _retry_pause(response, attempt: int) -> float:
    """Pause before the next attempt; follows Retry-After when the server sends it."""
    headers = getattr(response, "headers", None)
    header = headers.get("Retry-After") if isinstance(headers, dict) else None
    if isinstance(header, str) and header.strip():
        try:
            return min(max(float(header), 0.0), DOI_METADATA_MAX_RETRY_AFTER_SECONDS)
        except ValueError:
            pass
    return DOI_METADATA_RETRY_BACKOFF_SECONDS * attempt


def get_doi_metadata(doi: str) -> dict | None:
    """Retrieve DOI metadata using DOI content negotiation.

    Temporary failures (time-outs, connection errors, rate limiting and server
    errors) are retried a few times with a growing pause, because a single
    slow answer should not leave a correct DOI unconfirmed.
    """
    normalized_doi = normalize_doi(doi)
    if not normalized_doi:
        return None

    url = DOI_RESOLVER_URL + quote(normalized_doi, safe="/")
    headers = {
        "Accept": DOI_METADATA_ACCEPT,
        "User-Agent": DOI_METADATA_USER_AGENT,
    }
    attempts = max(1, DOI_METADATA_RETRY_ATTEMPTS)
    for attempt in range(1, attempts + 1):
        try:
            response = requests.get(
                url,
                headers=headers,
                timeout=DOI_METADATA_TIMEOUT,
            )
            if response.status_code == 404:
                return {"_lookup_error": "not_found"}
            if response.status_code in DOI_METADATA_RETRY_STATUSES and attempt < attempts:
                logger.info(
                    "DOI resolver returned %s for %s (attempt %s/%s); retrying.",
                    response.status_code, normalized_doi, attempt, attempts,
                )
                time.sleep(_retry_pause(response, attempt))
                continue
            response.raise_for_status()
            payload = response.json()
        except (requests.Timeout, requests.ConnectionError) as exc:
            if attempt < attempts:
                logger.info(
                    "DOI lookup for %s failed (attempt %s/%s): %s; retrying.",
                    normalized_doi, attempt, attempts, exc,
                )
                time.sleep(DOI_METADATA_RETRY_BACKOFF_SECONDS * attempt)
                continue
            logger.info("Could not resolve metadata for DOI %s: %s", normalized_doi, exc)
            return None
        except (requests.RequestException, ValueError) as exc:
            logger.info("Could not resolve metadata for DOI %s: %s", normalized_doi, exc)
            return None

        return payload if isinstance(payload, dict) else None
    return None


def _check_metadata_match(
    doi: str,
    citation_title: str | None,
    metadata: dict | None,
    citation_authors=None,
) -> tuple[bool, str | None]:
    if not normalize_doi(doi):
        return False, None
    if not _normalize_title(citation_title):
        return False, "The citation title could not be read, so the DOI could not be checked."
    if metadata is None:
        return False, "Publication metadata for this DOI could not be retrieved."
    lookup_error = metadata.get("_lookup_error")
    if lookup_error == "not_found":
        return False, "This DOI was not found by the DOI resolver. Check the citation."
    if lookup_error:
        return False, "DOI metadata could not be checked right now. Please try again later."

    normalized_doi = normalize_doi(doi)
    resolved_doi = normalize_doi(metadata.get("DOI") or metadata.get("doi"))
    if resolved_doi != normalized_doi:
        return False, "The DOI resolver did not confirm this DOI."

    metadata_title = metadata.get("title")
    if isinstance(metadata_title, list):
        metadata_title = metadata_title[0] if metadata_title else None
    if not isinstance(metadata_title, str) or not metadata_title.strip():
        return False, "The DOI record does not include a title to compare."
    if not titles_match(citation_title, metadata_title):
        return False, "The title linked to this DOI does not match the citation title."

    citation_first_author = _first_surname(citation_authors)
    metadata_first_author = _first_surname(metadata.get("author"))
    if (
        citation_first_author
        and metadata_first_author
        and citation_first_author != metadata_first_author
    ):
        return False, "The first author linked to this DOI does not match the citation."
    return True, None


def metadata_year(metadata: dict | None) -> int | None:
    """Return the publication year from DOI (CSL-JSON) metadata, if present."""
    if not isinstance(metadata, dict):
        return None
    for field in ("issued", "published-print", "published-online", "published", "created"):
        value = metadata.get(field)
        if not isinstance(value, dict):
            continue
        parts = value.get("date-parts")
        if isinstance(parts, list) and parts and isinstance(parts[0], list) and parts[0]:
            year = parts[0][0]
            if isinstance(year, int) and 1500 <= year <= 2100:
                return year
            if isinstance(year, str) and year.isdigit() and 1500 <= int(year) <= 2100:
                return int(year)
    return None


def verify_doi_identity(
    doi: str | None,
    citation_title: str | None,
    citation_authors=None,
) -> tuple[bool, str | None]:
    """Check that the metadata resolved from a DOI describes the citation."""
    normalized_doi = normalize_doi(doi)
    if not normalized_doi:
        return False, None
    return _check_metadata_match(
        normalized_doi,
        citation_title,
        get_doi_metadata(normalized_doi),
        citation_authors,
    )


def verify_references_doi_identity(references: list[dict]) -> list[dict]:
    """Add DOI identity results to references, resolving unique DOIs in parallel."""
    unique_dois = list(dict.fromkeys(
        normalized
        for normalized in (normalize_doi(ref.get("doi")) for ref in references)
        if normalized
    ))
    metadata_by_doi: dict[str, dict | None] = {}
    if unique_dois:
        with ThreadPoolExecutor(max_workers=MAX_CONCURRENT_DOI_LOOKUPS) as executor:
            metadata_by_doi.update(zip(unique_dois, executor.map(get_doi_metadata, unique_dois)))
        # Second round: DOIs whose metadata could not be retrieved (usually
        # because of rate limiting) are tried again one by one, more slowly.
        failed_dois = [doi for doi in unique_dois if metadata_by_doi.get(doi) is None]
        if failed_dois:
            logger.info("Retrying metadata for %s DOI(s) one by one.", len(failed_dois))
        for doi in failed_dois:
            time.sleep(DOI_METADATA_SECOND_PASS_PAUSE_SECONDS)
            metadata_by_doi[doi] = get_doi_metadata(doi)

    verified_references = []
    for reference in references:
        item = reference.copy()
        doi = normalize_doi(item.get("doi"))
        item["doi_identity_verified"] = False
        item["verification_note"] = None
        if not doi:
            verified_references.append(item)
            continue

        title = item.get("title")
        is_verified, note = _check_metadata_match(
            doi,
            title,
            metadata_by_doi.get(doi),
            item.get("authors"),
        )
        item["doi_identity_verified"] = is_verified
        item["verification_note"] = note

        # GROBID sometimes reads an article number such as "a1924" as the
        # year. When the DOI is confirmed, its official year is more reliable.
        if is_verified:
            official_year = metadata_year(metadata_by_doi.get(doi))
            if official_year and official_year != item.get("year"):
                if item.get("year"):
                    item["extracted_year"] = item.get("year")
                item["year"] = official_year
        verified_references.append(item)

    return verified_references
