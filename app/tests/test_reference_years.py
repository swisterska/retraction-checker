"""Publication years are corrected from confirmed DOI metadata."""

from types import SimpleNamespace

from app.services import doi_identity
from app.services.doi_identity import metadata_year, verify_references_doi_identity

NICE_TITLE = "Prevention and treatment of surgical site infection: summary of NICE guidance"
NICE_METADATA = {
    "DOI": "10.1136/bmj.a1924",
    "title": NICE_TITLE,
    "author": [{"family": "Leaper", "given": "David"}],
    "issued": {"date-parts": [[2008, 10, 28]]},
}


def test_metadata_year_reads_csl_dates():
    assert metadata_year(NICE_METADATA) == 2008
    assert metadata_year({"published-online": {"date-parts": [["2019", 5]]}}) == 2019
    assert metadata_year({"issued": {"date-parts": [[None]]}}) is None
    assert metadata_year(None) is None


def test_confirmed_doi_replaces_a_misread_year(monkeypatch):
    monkeypatch.setattr(doi_identity, "get_doi_metadata", lambda doi: NICE_METADATA)

    [reference] = verify_references_doi_identity([{
        "title": "Prevention and treatment of surgical site infection: Summary of NICE guidance",
        "authors": ["D Leaper"],
        "year": 1924,  # GROBID read the article number "a1924" as the year
        "doi": "10.1136/bmj.a1924",
    }])

    assert reference["doi_identity_verified"] is True
    assert reference["year"] == 2008
    assert reference["extracted_year"] == 1924


def test_unconfirmed_doi_keeps_the_extracted_year(monkeypatch):
    monkeypatch.setattr(doi_identity, "get_doi_metadata", lambda doi: NICE_METADATA)

    [reference] = verify_references_doi_identity([{
        "title": "A completely different paper about something else",
        "authors": [],
        "year": 1924,
        "doi": "10.1136/bmj.a1924",
    }])

    assert reference["doi_identity_verified"] is False
    assert reference["year"] == 1924


def test_fix_script_only_corrects_matching_titles():
    from app.fix_reference_years import find_year_corrections

    good = SimpleNamespace(doi="10.1136/bmj.a1924", year=1924, title=NICE_TITLE)
    already_right = SimpleNamespace(doi="10.1136/bmj.a1924", year=2008, title=NICE_TITLE)
    wrong_doi = SimpleNamespace(doi="10.1136/bmj.a1924", year=1924, title="Unrelated title here")
    no_doi = SimpleNamespace(doi=None, year=1924, title=NICE_TITLE)

    corrections = find_year_corrections(
        [good, already_right, wrong_doi, no_doi],
        lookup=lambda doi: NICE_METADATA,
    )

    assert corrections == [(good, 1924, 2008)]
