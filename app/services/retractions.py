
import logging
import os
import tempfile
import time

import pandas as pd
import requests

from app.services.doi import normalize_doi


logger = logging.getLogger(__name__)

RETRACTION_WATCH_URL = (
    "https://gitlab.com/crossref/retraction-watch-data/"
    "-/raw/main/retraction_watch.csv"
)

UPDATE_INTERVAL_HOURS = 24
REQUEST_TIMEOUT = 30


# Retraction Watch lists several kinds of notices, not only retractions.
NOTICE_RETRACTION = "retraction"
NOTICE_EXPRESSION_OF_CONCERN = "expression_of_concern"
NOTICE_CORRECTION = "correction"
NOTICE_REINSTATED = "reinstated"

_NATURE_TO_NOTICE = {
    "retraction": NOTICE_RETRACTION,
    "expression of concern": NOTICE_EXPRESSION_OF_CONCERN,
    "correction": NOTICE_CORRECTION,
    "reinstatement": NOTICE_REINSTATED,
}

NOTICE_NOTES = {
    NOTICE_EXPRESSION_OF_CONCERN: (
        "Retraction Watch lists an expression of concern for this paper. "
        "It is not retracted, but its reliability has been questioned. "
        "Read the notice before relying on it."
    ),
    NOTICE_CORRECTION: (
        "A correction was published for this paper. It is not retracted."
    ),
    NOTICE_REINSTATED: (
        "This paper was retracted and later reinstated. "
        "It is not currently retracted."
    ),
}


# Used only to break ties between notices published on the same day.
_NOTICE_SEVERITY = {
    NOTICE_REINSTATED: 0,
    NOTICE_CORRECTION: 1,
    NOTICE_EXPRESSION_OF_CONCERN: 2,
}


def _current_notices(df: pd.DataFrame) -> dict[str, str]:
    """Return the current notice for every DOI, using all its Retraction Watch rows.

    A retraction wins over all later corrections and expressions of concern,
    unless a reinstatement was issued on or after the last retraction. For a
    paper that is not retracted, the most recent notice is used, because a
    later correction or reinstatement usually shows how an expression of
    concern was resolved.
    """
    def last_date(kind):
        return df[df["notice"] == kind].groupby("doi")["notice_date"].max()

    present = df.groupby(["doi", "notice"]).size().unstack(fill_value=0) > 0
    for kind in _NATURE_TO_NOTICE.values():
        if kind not in present.columns:
            present[kind] = False

    reinstated_after = pd.concat(
        [last_date(NOTICE_RETRACTION).rename("retracted"),
         last_date(NOTICE_REINSTATED).rename("reinstated")],
        axis=1,
    ).reindex(present.index)
    reinstated_after = reinstated_after["reinstated"].notna() & (
        reinstated_after["retracted"].isna()
        | (reinstated_after["reinstated"] >= reinstated_after["retracted"])
    )

    # Most recent notice other than a retraction; notices without a date count
    # as the oldest, and on the same day the more serious notice is kept.
    others = df[df["notice"] != NOTICE_RETRACTION].assign(
        _date=lambda frame: frame["notice_date"].fillna(pd.Timestamp.min),
        _severity=lambda frame: frame["notice"].map(_NOTICE_SEVERITY),
    )
    latest_other = (
        others.sort_values(["doi", "_date", "_severity"])
        .groupby("doi")["notice"].last()
    )

    current = latest_other.reindex(present.index).astype(object)
    current[present[NOTICE_RETRACTION] & ~reinstated_after] = NOTICE_RETRACTION
    current[present[NOTICE_RETRACTION] & reinstated_after] = NOTICE_REINSTATED
    return current.dropna().to_dict()


class RetractionDataError(RuntimeError):
    """Raised when no usable Retraction Watch dataset is available."""


def should_update(
    path: str,
    max_age_hours: int = UPDATE_INTERVAL_HOURS,
) -> bool:
    """Check whether the local dataset is missing or outdated."""

    if not os.path.isfile(path):
        logger.info(
            "Retraction Watch dataset does not exist: %s",
            path,
        )
        return True

    age = time.time() - os.path.getmtime(path)
    update_required = age >= max_age_hours * 3600

    if update_required:
        logger.info(
            "Retraction Watch dataset is outdated (age: %.2f hours).",
            age / 3600,
        )

    return update_required


def validate_retractions_csv(csv_path: str) -> None:
    """Validate the downloaded Retraction Watch CSV."""

    df = pd.read_csv(
        csv_path,
        encoding="utf-8",
        encoding_errors="replace",
        low_memory=False,
    )

    if "OriginalPaperDOI" not in df.columns:
        raise ValueError(
            "Invalid Retraction Watch dataset: "
            "OriginalPaperDOI column is missing."
        )

    normalized_dois = df["OriginalPaperDOI"].map(normalize_doi)
    valid_dois = normalized_dois.dropna()

    if valid_dois.empty:
        raise ValueError(
            "Invalid Retraction Watch dataset: "
            "no valid DOIs found."
        )

    logger.info(
        "Retraction Watch CSV validation successful: "
        "%d rows, %d unique valid DOIs.",
        len(df),
        valid_dois.nunique(),
    )


def update_retractions_from_gitlab(save_path: str) -> None:
    """
    Download, validate and atomically replace the local dataset.

    The existing dataset is preserved if downloading or validation fails.
    """

    start_time = time.perf_counter()

    logger.info("Starting Retraction Watch dataset download.")

    response = requests.get(
        RETRACTION_WATCH_URL,
        timeout=REQUEST_TIMEOUT,
    )
    response.raise_for_status()

    if not response.content:
        raise ValueError("GitLab returned an empty dataset.")

    directory = os.path.dirname(os.path.abspath(save_path))
    os.makedirs(directory, exist_ok=True)

    temporary_path = None

    try:
        with tempfile.NamedTemporaryFile(
            mode="wb",
            suffix=".csv",
            prefix=".retractions_",
            dir=directory,
            delete=False,
        ) as temporary_file:
            temporary_file.write(response.content)
            temporary_path = temporary_file.name

        validate_retractions_csv(temporary_path)

        os.replace(temporary_path, save_path)
        temporary_path = None

        elapsed_time = time.perf_counter() - start_time

        logger.info(
            "Retraction Watch dataset updated successfully: "
            "path=%s, size=%.2f MB, duration=%.2f seconds.",
            save_path,
            len(response.content) / (1024 * 1024),
            elapsed_time,
        )

    finally:
        if temporary_path and os.path.exists(temporary_path):
            os.remove(temporary_path)


def ensure_retractions_dataset(
    csv_path: str,
    max_age_hours: int = UPDATE_INTERVAL_HOURS,
) -> bool:
    """
    Ensure that a valid local dataset is available.

    Returns True if a new dataset was downloaded.
    Returns False if the existing dataset was reused.
    """

    if not should_update(csv_path, max_age_hours):
        logger.info(
            "Using existing Retraction Watch dataset: %s",
            csv_path,
        )
        return False

    try:
        update_retractions_from_gitlab(csv_path)
        return True

    except Exception as exc:
        if os.path.isfile(csv_path):
            logger.exception(
                "Retraction Watch update failed. "
                "Using the existing local dataset: %s",
                csv_path,
            )
            return False

        logger.exception(
            "Retraction Watch download failed and no local dataset exists."
        )
        raise RetractionDataError(
            "No usable Retraction Watch dataset is available."
        ) from exc


class RetractionService:
    def __init__(self, csv_path: str, can_verify_absence: bool = True):
        self.can_verify_absence = can_verify_absence
        start_time = time.perf_counter()

        logger.info(
            "Loading Retraction Watch dataset from: %s",
            csv_path,
        )

        try:
            self.df = pd.read_csv(
                csv_path,
                encoding="utf-8",
                encoding_errors="replace",
                low_memory=False,
            )
        except (OSError, pd.errors.ParserError, UnicodeError) as exc:
            logger.exception("Could not load the Retraction Watch dataset.")
            raise RetractionDataError(
                "The Retraction Watch dataset could not be loaded."
            ) from exc

        doi_column = "OriginalPaperDOI"

        if doi_column not in self.df.columns:
            logger.error(
                "Retraction Watch dataset is missing column: %s",
                doi_column,
            )
            raise RetractionDataError(
                "The Retraction Watch dataset is missing its DOI column."
            )

        self.df["doi"] = self.df[doi_column].map(normalize_doi)
        # Retraction Watch writes "unavailable" when a paper has no DOI.
        self.df = self.df[
            self.df["doi"].notna() & self.df["doi"].str.startswith("10.")
        ].copy()

        if self.df.empty:
            logger.error(
                "Retraction Watch dataset contains no valid DOIs."
            )
            raise RetractionDataError(
                "Retraction Watch dataset contains no valid DOIs."
            )

        if "Reason" not in self.df.columns:
            self.df["Reason"] = None

        # Older or test files without RetractionNature are treated as retractions.
        if "RetractionNature" in self.df.columns:
            self.df["notice"] = (
                self.df["RetractionNature"].astype(str).str.strip().str.lower()
                .map(_NATURE_TO_NOTICE)
            )
        else:
            self.df["notice"] = NOTICE_RETRACTION
        if "RetractionDate" in self.df.columns:
            self.df["notice_date"] = pd.to_datetime(
                self.df["RetractionDate"], errors="coerce", format="%m/%d/%Y %H:%M"
            )
        else:
            self.df["notice_date"] = pd.NaT
        self.df = self.df[self.df["notice"].notna()].copy()

        self.notice_by_doi = _current_notices(self.df)
        self.doi_set = {
            doi for doi, notice in self.notice_by_doi.items()
            if notice == NOTICE_RETRACTION
        }

        retractions = self.df[self.df["notice"] == NOTICE_RETRACTION]
        self.reason_by_doi = (
            retractions.drop_duplicates(subset=["doi"], keep="first")
            .set_index("doi")["Reason"]
            .to_dict()
        )

        elapsed_time = time.perf_counter() - start_time

        logger.info(
            "Retraction Watch dataset loaded: "
            "rows=%d, unique_dois=%d, duration=%.2f seconds.",
            len(self.df),
            len(self.doi_set),
            elapsed_time,
        )

    def normalize_doi(self, doi: str | None) -> str | None:
        return normalize_doi(doi)

    def is_retracted(self, doi: str | None) -> bool:
        doi_norm = self.normalize_doi(doi)
        return doi_norm in self.doi_set if doi_norm else False

    def get_notice(self, doi: str | None) -> str | None:
        """Current Retraction Watch notice for a DOI (None if it is not listed)."""
        doi_norm = self.normalize_doi(doi)
        return self.notice_by_doi.get(doi_norm) if doi_norm else None

    def get_notice_note(self, doi: str | None) -> str | None:
        """User-facing note for notices that are not retractions."""
        return NOTICE_NOTES.get(self.get_notice(doi))

    def get_retraction_reason(self, doi: str | None) -> str | None:
        doi_norm = self.normalize_doi(doi)

        if not doi_norm:
            return None

        reason = self.reason_by_doi.get(doi_norm)

        if pd.isna(reason) or not reason:
            return None

        return str(reason).strip()

    def mark_retracted(self, references: list[dict]) -> list[dict]:
        start_time = time.perf_counter()

        enriched = []
        retracted_count = 0

        for ref in references:
            doi = ref.get("doi")
            doi_identity_verified = ref.get("doi_identity_verified") is True
            doi_is_listed = self.is_retracted(doi)
            is_retracted = doi_identity_verified and doi_is_listed

            if is_retracted:
                retracted_count += 1

            new_ref = ref.copy()
            new_ref["retracted"] = is_retracted
            if is_retracted:
                new_ref["verification_status"] = "retracted"
            elif self.normalize_doi(doi):
                if not doi_identity_verified:
                    new_ref["verification_status"] = "not_verified"
                    if doi_is_listed:
                        new_ref["verification_note"] = (
                            "This DOI appears in Retraction Watch, but its match "
                            "to the citation could not be confirmed. Review it manually."
                        )
                    else:
                        new_ref.setdefault(
                            "verification_note",
                            "The DOI could not be confirmed against the citation title.",
                        )
                elif self.get_notice(doi) == NOTICE_EXPRESSION_OF_CONCERN:
                    new_ref["verification_status"] = "not_verified"
                    new_ref["verification_note"] = self.get_notice_note(doi)
                elif self.can_verify_absence:
                    new_ref["verification_status"] = "verified"
                    new_ref["verification_note"] = self.get_notice_note(doi)
                else:
                    new_ref["verification_status"] = "not_verified"
                    new_ref["verification_note"] = (
                        "The Retraction Watch data was not current, so absence "
                        "of a retraction could not be confirmed."
                    )
            else:
                new_ref["verification_status"] = "missing_doi"
                new_ref["verification_note"] = None
            new_ref["retraction_reason"] = (
                self.get_retraction_reason(doi)
                if is_retracted
                else None
            )

            enriched.append(new_ref)

        elapsed_time = time.perf_counter() - start_time

        logger.info(
            "Retraction screening completed: "
            "references=%d, retracted=%d, duration=%.2f seconds.",
            len(references),
            retracted_count,
            elapsed_time,
        )

        return enriched
