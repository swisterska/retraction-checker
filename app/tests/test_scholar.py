"""Tests for importing a Google Scholar CSV and tracking missing PDFs."""

import io
from pathlib import Path

import pytest

from app.database import db
from app.main import create_app
from app.models import AnalysisJob, ScholarPublication, UploadedDocument, User
from app.services.scholar_import import (
    ScholarCsvError,
    check_pdf_title,
    match_publications_to_documents,
    normalize_title,
    parse_scholar_csv,
    title_similarity,
)


VALID_PDF_PATH = Path(__file__).parent / "fixtures" / "testychat.pdf"
GUIDELINES_PDF_PATH = Path(__file__).parent / "fixtures" / "test.pdf"
GUIDELINES_TITLE = (
    "ESCMID/EUCIC clinical practice guidelines on perioperative antibiotic "
    "prophylaxis in patients colonized by multidrug-resistant Gram-negative "
    "bacteria before surgery"
)

SCHOLAR_CSV = (
    "﻿Authors,Title,Publication,Volume,Number,Pages,Year,Publisher\n"
    '"J Świsterska, A Kowalski","Detecting retracted references in biomedical papers","Journal of X",12,3,1-10,2024,Elsevier\n'
    '"A Nowak","Deep learning for drug sensitivity: a review","Bioinformatics",,,,2023,\n'
    '"A Nowak","Deep learning for drug sensitivity: A Review.","Bioinformatics",,,,2023,\n'
    '"B Kowalska","Retraction Watch database analysis 2020","Scientometrics",,,,2020,\n'
)


# --- CSV parsing and title matching ---------------------------------------

def test_parse_scholar_csv_reads_titles_and_skips_duplicates():
    publications = parse_scholar_csv(SCHOLAR_CSV.encode("utf-8"))

    assert [item["title"] for item in publications] == [
        "Detecting retracted references in biomedical papers",
        "Deep learning for drug sensitivity: a review",
        "Retraction Watch database analysis 2020",
    ]
    assert publications[0]["authors"] == "J Świsterska, A Kowalski"
    assert publications[0]["publication"] == "Journal of X"
    assert publications[0]["year"] == 2024


def test_parse_scholar_csv_accepts_semicolons_and_polish_headers():
    publications = parse_scholar_csv("Autorzy;Tytuł;Rok\nX;Jakiś tytuł pracy;2021\n".encode("utf-8"))

    assert publications == [{
        "title": "Jakiś tytuł pracy",
        "normalized_title": "jakis tytul pracy",
        "authors": "X",
        "publication": None,
        "year": 2021,
    }]


@pytest.mark.parametrize("raw, code", [
    (b"", "EMPTY_SCHOLAR_CSV"),
    (b"Name,Value\nfoo,bar\n", "INVALID_SCHOLAR_CSV"),
    (b"Authors,Title,Year\nX,,2020\n", "EMPTY_SCHOLAR_CSV"),
])
def test_parse_scholar_csv_rejects_unusable_files(raw, code):
    with pytest.raises(ScholarCsvError) as error:
        parse_scholar_csv(raw)
    assert error.value.code == code


def test_title_similarity_tolerates_formatting_but_not_different_papers():
    def similarity(left, right):
        return title_similarity(normalize_title(left), normalize_title(right))

    assert similarity("COVID-19 and retractions", "Covid 19 and Retractions.") == 1.0
    assert similarity(
        "Machine learning approaches to predict cancer cell line drug response",
        "Machine learning approaches to predict cancer cell-line drug responses",
    ) >= 0.93
    assert similarity(
        "Detecting retracted references in biomedical papers",
        "Detecting retracted references in clinical papers",
    ) < 0.93
    assert similarity("Retraction analysis 2020", "Retraction analysis 2021") == 0.0


def test_matching_uses_pdf_title_or_file_name_and_each_document_once():
    class Publication:
        def __init__(self, id, title):
            self.id = id
            self.normalized_title = normalize_title(title)

    class Document:
        def __init__(self, id, filename, document_title=None):
            self.id = id
            self.filename = filename
            self.document_title = document_title

    publications = [
        Publication(1, "Detecting retracted references in biomedical papers"),
        Publication(2, "Deep learning for drug sensitivity: a review"),
        Publication(3, "Detecting retracted references in biomedical papers!"),
    ]
    documents = [
        Document(10, "paper.pdf", "Detecting Retracted References in Biomedical Papers"),
        Document(11, "Deep_learning_for_drug_sensitivity-a_review.pdf"),
    ]

    matches = match_publications_to_documents(publications, documents)

    assert {key: (doc.id, method) for key, (doc, method) in matches.items()} in (
        {1: (10, "title"), 2: (11, "filename")},
        {3: (10, "title"), 2: (11, "filename")},
    )
    assert match_publications_to_documents(publications, documents, {10, 11}) == {}


def test_check_pdf_title_finds_the_title_in_metadata_text_or_file_name():
    with GUIDELINES_PDF_PATH.open("rb") as pdf:
        pdf.read(5)
        match = check_pdf_title(pdf, GUIDELINES_TITLE, "upload.pdf")
        assert pdf.tell() == 5  # the stream is left where it was
    assert match["matches"] is True
    assert match["method"] == "metadata"

    with GUIDELINES_PDF_PATH.open("rb") as pdf:
        other = check_pdf_title(pdf, "Deep learning for drug sensitivity: a review", "upload.pdf")
    assert other["matches"] is False
    assert other["detected_title"].startswith("ESCMID/EUCIC clinical practice guidelines")

    with VALID_PDF_PATH.open("rb") as pdf:
        by_name = check_pdf_title(
            pdf,
            "Deep learning for drug sensitivity: a review",
            "Deep_learning_for_drug_sensitivity_a_review.pdf",
        )
    assert by_name["matches"] is True
    assert by_name["method"] == "filename"

    assert check_pdf_title(io.BytesIO(b"not a pdf"), GUIDELINES_TITLE)["matches"] is None


# --- API -------------------------------------------------------------------

@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setattr(
        "app.route_modules.auth.send_verification_email",
        lambda _email, _token: None,
    )
    app = create_app({
        "TESTING": True,
        "SQLALCHEMY_DATABASE_URI": "sqlite://",
        "SQLALCHEMY_BINDS": {"users": "sqlite://"},
        "ANALYSIS_UPLOAD_DIR": str(tmp_path / "queued-uploads"),
        "SECRET_KEY": "test-only-secret-key",
    })

    with app.app_context():
        db.create_all()

    with app.test_client() as test_client:
        csrf = test_client.get("/api/csrf").json["csrf_token"]
        credentials = {"email": "scholar@example.com", "password": "StrongTestPassword123!"}
        assert test_client.post(
            "/api/register", json=credentials, headers={"X-CSRF-Token": csrf}
        ).status_code == 201
        user = User.query.filter_by(email=credentials["email"]).one()
        user.email_verified = True
        db.session.commit()
        # Read the id before the next request: afterwards the object is no
        # longer attached to a database session.
        user_id = user.id
        login = test_client.post("/api/login", json=credentials, headers={"X-CSRF-Token": csrf})
        assert login.status_code == 200

        test_client.csrf_token = login.json["csrf_token"]
        test_client.user_id = user_id
        yield test_client


def _headers(client):
    return {"X-CSRF-Token": client.csrf_token}


def _import_csv(client, text=SCHOLAR_CSV, filename="citations.csv"):
    return client.post(
        "/api/scholar/import",
        data={"file": (io.BytesIO(text.encode("utf-8")), filename)},
        headers=_headers(client),
        content_type="multipart/form-data",
    )


def _by_title(payload):
    return {item["title"]: item for item in payload["publications"]}


def test_scholar_import_requires_login():
    app = create_app({
        "TESTING": True,
        "SQLALCHEMY_DATABASE_URI": "sqlite://",
        "SQLALCHEMY_BINDS": {"users": "sqlite://"},
    })
    with app.test_client() as anonymous:
        assert anonymous.get("/api/scholar/publications").status_code == 401


def test_import_shows_which_papers_are_already_checked(client):
    db.session.add(UploadedDocument(
        user_id=client.user_id,
        filename="first.pdf",
        document_title="Detecting Retracted References in Biomedical Papers",
        processing_status="completed",
    ))
    db.session.commit()

    response = _import_csv(client)

    assert response.status_code == 200
    payload = response.json
    assert payload["imported_count"] == 3
    assert payload["source_filename"] == "citations.csv"
    assert payload["summary"] == {
        "total": 3, "checked": 1, "processing": 0, "missing": 2, "failed": 0, "ignored": 0,
    }
    checked = _by_title(payload)["Detecting retracted references in biomedical papers"]
    assert checked["status"] == "checked"
    assert checked["match_method"] == "title"
    assert checked["document"]["filename"] == "first.pdf"


def test_import_rejects_files_that_are_not_scholar_csv(client):
    assert _import_csv(client, filename="list.txt").json["code"] == "INVALID_FILE_FORMAT"
    response = _import_csv(client, text="Name,Value\nx,y\n")
    assert response.status_code == 400
    assert response.json["code"] == "INVALID_SCHOLAR_CSV"


def test_marking_a_paper_as_not_mine_survives_a_new_import(client):
    _import_csv(client)
    paper = _by_title(client.get("/api/scholar/publications").json)[
        "Retraction Watch database analysis 2020"
    ]

    response = client.patch(
        f"/api/scholar/publications/{paper['id']}",
        json={"ignored": True},
        headers=_headers(client),
    )
    assert response.status_code == 200
    assert response.json["summary"]["ignored"] == 1
    assert response.json["summary"]["total"] == 2

    reimported = _import_csv(client).json
    assert _by_title(reimported)["Retraction Watch database analysis 2020"]["status"] == "ignored"


def test_new_import_replaces_titles_missing_from_the_new_file(client):
    _import_csv(client)
    smaller = "Authors,Title,Year\nA Nowak,Deep learning for drug sensitivity: a review,2023\n"

    payload = _import_csv(client, text=smaller).json

    assert list(_by_title(payload)) == ["Deep learning for drug sensitivity: a review"]
    assert ScholarPublication.query.filter_by(user_id=client.user_id).count() == 1


def test_uploading_a_missing_pdf_queues_it_and_links_the_result(client):
    _import_csv(client)
    paper = _by_title(client.get("/api/scholar/publications").json)[
        "Deep learning for drug sensitivity: a review"
    ]

    response = client.post(
        f"/api/scholar/publications/{paper['id']}/upload",
        data={
            "file": (io.BytesIO(VALID_PDF_PATH.read_bytes()), "any-name.pdf"),
            # testychat.pdf is not this paper, so confirm the upload.
            "force": "true",
        },
        headers=_headers(client),
        content_type="multipart/form-data",
    )

    assert response.status_code == 202
    queued = _by_title(response.json)["Deep learning for drug sensitivity: a review"]
    assert queued["status"] == "processing"
    assert queued["job"]["status"] == "queued"

    # The worker finishes the job and saves a document whose title differs.
    document = UploadedDocument(
        user_id=client.user_id,
        filename="any-name.pdf",
        document_title=None,
        processing_status="completed",
    )
    db.session.add(document)
    db.session.flush()
    document_id = document.id
    job = db.session.get(AnalysisJob, response.json["job_id"])
    job.status = "completed"
    job.document_id = document_id
    db.session.commit()

    linked = _by_title(client.get("/api/scholar/publications").json)[
        "Deep learning for drug sensitivity: a review"
    ]
    assert linked["status"] == "checked"
    assert linked["match_method"] == "upload"
    assert linked["document"]["id"] == document_id


def test_failed_upload_is_reported_and_deleted_documents_become_missing(client):
    _import_csv(client)
    title = "Retraction Watch database analysis 2020"
    publication = ScholarPublication.query.filter_by(user_id=client.user_id, title=title).one()
    publication_id = publication.id
    db.session.add(AnalysisJob(
        id="f" * 32,
        user_id=client.user_id,
        email="scholar@example.com",
        filename="broken.pdf",
        pdf_path="/nonexistent/broken.pdf",
        status="failed",
        error_code="GROBID_EMPTY_RESPONSE",
    ))
    publication.pending_job_id = "f" * 32
    db.session.commit()

    failed = _by_title(client.get("/api/scholar/publications").json)[title]
    assert failed["status"] == "failed"
    assert failed["job"]["error_code"] == "GROBID_EMPTY_RESPONSE"

    # Each request ends the previous database session, so load the row again.
    publication = db.session.get(ScholarPublication, publication_id)
    publication.pending_job_id = None
    publication.document_id = 99999
    db.session.commit()
    missing = _by_title(client.get("/api/scholar/publications").json)[title]
    assert missing["status"] == "missing"


def test_other_users_cannot_change_my_list(client):
    _import_csv(client)
    paper_id = client.get("/api/scholar/publications").json["publications"][0]["id"]
    db.session.get(ScholarPublication, paper_id).user_id = client.user_id + 1
    db.session.commit()

    response = client.patch(
        f"/api/scholar/publications/{paper_id}",
        json={"ignored": True},
        headers=_headers(client),
    )
    assert response.status_code == 404


def test_removing_the_list(client):
    _import_csv(client)
    response = client.delete("/api/scholar/publications", headers=_headers(client))
    assert response.status_code == 200
    assert response.json["publications"] == []
    assert response.json["summary"]["total"] == 0


def _upload(client, publication_id, path, filename, force=False):
    data = {"file": (io.BytesIO(path.read_bytes()), filename)}
    if force:
        data["force"] = "true"
    return client.post(
        f"/api/scholar/publications/{publication_id}/upload",
        data=data,
        headers=_headers(client),
        content_type="multipart/form-data",
    )


def test_upload_warns_when_the_pdf_is_a_different_paper(client):
    _import_csv(client)
    paper = _by_title(client.get("/api/scholar/publications").json)[
        "Detecting retracted references in biomedical papers"
    ]

    response = _upload(client, paper["id"], GUIDELINES_PDF_PATH, "paper.pdf")

    assert response.status_code == 409
    assert response.json["code"] == "TITLE_MISMATCH"
    assert response.json["expected_title"] == paper["title"]
    assert response.json["detected_title"].startswith("ESCMID/EUCIC")
    assert AnalysisJob.query.count() == 0

    confirmed = _upload(client, paper["id"], GUIDELINES_PDF_PATH, "paper.pdf", force=True)
    assert confirmed.status_code == 202


def test_upload_accepts_the_right_pdf_without_asking(client):
    csv_text = f'Authors,Title,Year\n"E Righi",{GUIDELINES_TITLE},2023\n'
    _import_csv(client, text=csv_text)
    paper = client.get("/api/scholar/publications").json["publications"][0]

    response = _upload(client, paper["id"], GUIDELINES_PDF_PATH, "test.pdf")

    assert response.status_code == 202
    assert response.json["publications"][0]["status"] == "processing"
