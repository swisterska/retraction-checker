
import pandas as pd
import pytest

from app.services.retractions import RetractionService


@pytest.fixture
def retraction_service(tmp_path):
    """Create a temporary Retraction Watch CSV for testing."""

    csv_path = tmp_path / "test_retractions.csv"

    df = pd.DataFrame({
        "OriginalPaperDOI": [
            "10.1002/jcb.23190",
            "10.1000/TEST123",
            None,
        ],
        "Reason": [
            "Investigation by Third Party;Removed;",
            "Unreliable Results;",
            None,
        ],
    })

    df.to_csv(csv_path, index=False)

    return RetractionService(str(csv_path))


def test_is_retracted_returns_true_for_known_doi(retraction_service):
    assert retraction_service.is_retracted("10.1002/jcb.23190") is True


def test_is_retracted_normalizes_doi_url(retraction_service):
    assert retraction_service.is_retracted(
        "https://doi.org/10.1002/jcb.23190"
    ) is True


def test_is_retracted_returns_false_for_unknown_doi(retraction_service):
    assert retraction_service.is_retracted("10.9999/unknown") is False


@pytest.mark.parametrize("doi", [None, "", "   "])
def test_is_retracted_returns_false_for_missing_doi(retraction_service, doi):
    assert retraction_service.is_retracted(doi) is False


def test_get_retraction_reason_returns_reason(retraction_service):
    reason = retraction_service.get_retraction_reason("10.1002/jcb.23190")

    assert reason == "Investigation by Third Party;Removed;"


def test_get_retraction_reason_returns_none_for_unknown_doi(retraction_service):
    assert retraction_service.get_retraction_reason("10.9999/unknown") is None


def test_mark_retracted_adds_status_and_reason(retraction_service):
    references = [
        {
            "doi": "10.1002/jcb.23190",
            "title": "Retracted article",
            "doi_identity_verified": True,
        },
        {
            "doi": "10.9999/unknown",
            "title": "Other article",
            "doi_identity_verified": True,
        },
        {"doi": None, "title": "Publication without DOI"},
    ]

    result = retraction_service.mark_retracted(references)

    assert result[0]["retracted"] is True
    assert result[0]["retraction_reason"] == "Investigation by Third Party;Removed;"
    assert result[0]["verification_status"] == "retracted"

    assert result[1]["retracted"] is False
    assert result[1]["retraction_reason"] is None
    assert result[1]["verification_status"] == "verified"
    assert result[2]["retracted"] is False
    assert result[2]["verification_status"] == "missing_doi"


def test_mark_retracted_does_not_modify_original_references(retraction_service):
    references = [{"doi": "10.1002/jcb.23190", "doi_identity_verified": True}]

    retraction_service.mark_retracted(references)

    assert "retracted" not in references[0]
    assert "retraction_reason" not in references[0]


def test_doi_in_retraction_watch_is_not_called_retracted_if_title_does_not_match(
    retraction_service,
):
    result = retraction_service.mark_retracted([{
        "doi": "10.1002/jcb.23190",
        "title": "A different paper title",
        "doi_identity_verified": False,
        "verification_note": "The title linked to this DOI does not match the citation title.",
    }])[0]

    assert result["retracted"] is False
    assert result["verification_status"] == "not_verified"
    assert "appears in Retraction Watch" in result["verification_note"]


def test_stale_dataset_does_not_confirm_non_retracted_publication(
    tmp_path,
):
    csv_path = tmp_path / "retractions.csv"
    pd.DataFrame({
        "OriginalPaperDOI": ["10.1000/retracted"],
        "Reason": ["Test reason"],
    }).to_csv(csv_path, index=False)
    service = RetractionService(str(csv_path), can_verify_absence=False)

    results = service.mark_retracted([
        {"doi": "10.1000/retracted", "doi_identity_verified": True},
        {"doi": "10.1000/not-listed", "doi_identity_verified": True},
        {"doi": None},
    ])

    assert [item["verification_status"] for item in results] == [
        "retracted",
        "not_verified",
        "missing_doi",
    ]


@pytest.fixture
def notice_service(tmp_path):
    """Retraction Watch rows with different kinds of notices."""
    csv_path = tmp_path / "notices.csv"
    pd.DataFrame({
        "OriginalPaperDOI": [
            "10.1/retracted",
            "10.1/concern",
            "10.1/corrected",
            "10.1/reinstated", "10.1/reinstated",
            "10.1/retracted-again", "10.1/retracted-again",
            "10.1/concern-then-retracted", "10.1/concern-then-retracted",
        ],
        "RetractionNature": [
            "Retraction",
            "Expression of concern",
            "Correction",
            "Retraction", "Reinstatement",
            "Reinstatement", "Retraction",
            "Expression of concern", "Retraction",
        ],
        "RetractionDate": [
            "1/5/2020 0:00",
            "2/5/2021 0:00",
            "3/5/2022 0:00",
            "1/1/2019 0:00", "6/1/2020 0:00",
            "1/1/2019 0:00", "6/1/2020 0:00",
            "1/1/2019 0:00", "6/1/2020 0:00",
        ],
        "Reason": ["Fraud;", None, None, "Error;", None, None, "Error;", None, "Fraud;"],
    }).to_csv(csv_path, index=False)
    return RetractionService(str(csv_path))


@pytest.mark.parametrize("doi, retracted", [
    ("10.1/retracted", True),
    ("10.1/concern", False),
    ("10.1/corrected", False),
    ("10.1/reinstated", False),
    ("10.1/retracted-again", True),
    ("10.1/concern-then-retracted", True),
])
def test_only_current_retractions_count_as_retracted(notice_service, doi, retracted):
    assert notice_service.is_retracted(doi) is retracted


def test_non_retraction_notices_get_their_own_status(notice_service):
    refs = [
        {"doi": doi, "doi_identity_verified": True}
        for doi in ("10.1/concern", "10.1/corrected", "10.1/reinstated", "10.1/retracted")
    ]
    concern, corrected, reinstated, retracted = notice_service.mark_retracted(refs)

    assert concern["retracted"] is False
    assert concern["verification_status"] == "not_verified"
    assert "expression of concern" in concern["verification_note"]

    assert corrected["verification_status"] == "verified"
    assert "correction" in corrected["verification_note"]

    assert reinstated["verification_status"] == "verified"
    assert "reinstated" in reinstated["verification_note"]

    assert retracted["verification_status"] == "retracted"
    assert retracted["retraction_reason"] == "Fraud;"


def test_most_recent_notice_is_used_when_a_paper_is_not_retracted(tmp_path):
    csv_path = tmp_path / "history.csv"
    pd.DataFrame({
        "OriginalPaperDOI": [
            "10.1/concern-then-corrected", "10.1/concern-then-corrected",
            "10.1/corrected-then-concern", "10.1/corrected-then-concern",
            "10.1/concern-then-reinstated", "10.1/concern-then-reinstated",
            "10.1/retracted-then-corrected", "10.1/retracted-then-corrected",
            "10.1/same-day", "10.1/same-day",
        ],
        "RetractionNature": [
            "Expression of concern", "Correction",
            "Correction", "Expression of concern",
            "Expression of concern", "Reinstatement",
            "Retraction", "Correction",
            "Correction", "Expression of concern",
        ],
        "RetractionDate": [
            "1/1/2019 0:00", "6/1/2020 0:00",
            "1/1/2019 0:00", "6/1/2020 0:00",
            "1/1/2019 0:00", "6/1/2020 0:00",
            "1/1/2019 0:00", "6/1/2020 0:00",
            "1/1/2019 0:00", "1/1/2019 0:00",
        ],
    }).to_csv(csv_path, index=False)
    service = RetractionService(str(csv_path))

    assert service.get_notice("10.1/concern-then-corrected") == "correction"
    assert service.get_notice("10.1/corrected-then-concern") == "expression_of_concern"
    assert service.get_notice("10.1/concern-then-reinstated") == "reinstated"
    # A later correction does not undo a retraction.
    assert service.get_notice("10.1/retracted-then-corrected") == "retraction"
    assert service.is_retracted("10.1/retracted-then-corrected") is True
    # On the same day, the more serious notice is kept.
    assert service.get_notice("10.1/same-day") == "expression_of_concern"
