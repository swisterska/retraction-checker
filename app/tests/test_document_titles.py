"""Tests for automatic and user-chosen document titles."""

from pathlib import Path
from types import SimpleNamespace

import pytest

from app.database import db
from app.main import create_app
from app.models import UploadedDocument, User
from app.services import document_titles
from app.services.document_titles import (
    detect_document_title,
    display_title,
    looks_like_real_title,
    title_from_filename,
)


FIXTURES = Path(__file__).parent / "fixtures"
GUIDELINES_TITLE = (
    "ESCMID/EUCIC clinical practice guidelines on perioperative antibiotic "
    "prophylaxis in patients colonized by multidrug-resistant Gram-negative "
    "bacteria before surgery"
)

TEI_HEADER = b"""<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><fileDesc><titleStmt>
<title level="a" type="main">Genistein protects  myocytes
against hypoxia</title></titleStmt></fileDesc></teiHeader></TEI>"""


@pytest.mark.parametrize("filename, expected", [
    ("Smith_2020-deep-learning_v2.pdf", "Smith 2020 deep learning v2"),
    ("myThesisDraft.pdf", "My Thesis Draft"),
    ("test.pdf", "Test"),
    ("", "Untitled document"),
])
def test_title_from_filename(filename, expected):
    assert title_from_filename(filename) == expected


@pytest.mark.parametrize("title, ok", [
    (GUIDELINES_TITLE, True),
    ("testychat", False),
    ("Microsoft Word - draft", False),
    ("report.docx", False),
    ("Untitled document", False),
    ("Deep learning", True),
    ("", False),
    (None, False),
])
def test_looks_like_real_title(title, ok):
    assert looks_like_real_title(title, "upload.pdf") is ok


def test_title_repeating_the_file_name_is_not_a_real_title():
    assert not looks_like_real_title("My Paper", "my_paper.pdf")


def test_detect_uses_metadata_title_without_calling_grobid(monkeypatch):
    monkeypatch.setattr(
        document_titles.requests, "post",
        lambda *a, **k: pytest.fail("GROBID should not be called"),
    )
    assert detect_document_title(str(FIXTURES / "test.pdf")) == GUIDELINES_TITLE


def test_detect_falls_back_to_grobid_header(monkeypatch):
    calls = []

    def fake_post(url, files, timeout):
        calls.append(url)
        return SimpleNamespace(content=TEI_HEADER, raise_for_status=lambda: None)

    monkeypatch.setattr(document_titles.requests, "post", fake_post)

    # testychat.pdf only has its file name ("testychat") as metadata title.
    title = detect_document_title(str(FIXTURES / "testychat.pdf"))

    assert title == "Genistein protects myocytes against hypoxia"
    assert calls and calls[0].endswith("/processHeaderDocument")


def test_detect_returns_none_when_grobid_is_down(monkeypatch):
    def broken_post(*args, **kwargs):
        raise document_titles.requests.ConnectionError("down")

    monkeypatch.setattr(document_titles.requests, "post", broken_post)
    assert detect_document_title(str(FIXTURES / "testychat.pdf")) is None


def test_display_title_prefers_custom_then_detected_then_file_name():
    doc = SimpleNamespace(custom_title=None, document_title=None, filename="deep_learning.pdf")
    assert display_title(doc) == "Deep learning"
    doc.document_title = "A detected paper title"
    assert display_title(doc) == "A detected paper title"
    doc.custom_title = "  My own name  "
    assert display_title(doc) == "My own name"


# --- API -------------------------------------------------------------------

@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(
        "app.route_modules.auth.send_verification_email",
        lambda _email, _token: None,
    )
    app = create_app({
        "TESTING": True,
        "SQLALCHEMY_DATABASE_URI": "sqlite://",
        "SQLALCHEMY_BINDS": {"users": "sqlite://"},
        "SECRET_KEY": "test-only-secret-key",
    })
    with app.app_context():
        db.create_all()

    with app.test_client() as test_client:
        csrf = test_client.get("/api/csrf").json["csrf_token"]
        credentials = {"email": "titles@example.com", "password": "StrongTestPassword123!"}
        assert test_client.post(
            "/api/register", json=credentials, headers={"X-CSRF-Token": csrf}
        ).status_code == 201
        user = User.query.filter_by(email=credentials["email"]).one()
        user.email_verified = True
        db.session.commit()
        # Read the id before the next request detaches the object.
        user_id = user.id
        login = test_client.post("/api/login", json=credentials, headers={"X-CSRF-Token": csrf})
        test_client.csrf_token = login.json["csrf_token"]
        test_client.user_id = user_id
        yield test_client


def _add_document(client, **fields):
    document = UploadedDocument(
        user_id=client.user_id,
        filename=fields.pop("filename", "my_first-paper.pdf"),
        processing_status="completed",
        **fields,
    )
    db.session.add(document)
    db.session.commit()
    return document.id


def _rename(client, document_id, title):
    return client.patch(
        f"/api/documents/{document_id}",
        json={"title": title},
        headers={"X-CSRF-Token": client.csrf_token},
    )


def test_document_list_includes_an_automatic_title(client):
    _add_document(client)
    document = client.get("/api/documents").json["documents"][0]
    assert document["title"] == "My first paper"
    assert document["filename"] == "my_first-paper.pdf"
    assert document["custom_title"] is None


def test_user_can_rename_and_reset_a_document(client):
    document_id = _add_document(client, document_title="Detected title of the paper")

    renamed = _rename(client, document_id, "  Chapter 2   sources ")
    assert renamed.status_code == 200
    assert renamed.json["title"] == "Chapter 2 sources"
    assert client.get("/api/documents").json["documents"][0]["title"] == "Chapter 2 sources"
    report = client.get(f"/api/documents/{document_id}/results").json
    assert report["document"]["title"] == "Chapter 2 sources"

    reset = _rename(client, document_id, "")
    assert reset.json["title"] == "Detected title of the paper"
    assert reset.json["custom_title"] is None


def test_rename_validates_input_and_ownership(client):
    document_id = _add_document(client)
    assert _rename(client, document_id, "x" * 301).json["code"] == "TITLE_TOO_LONG"
    bad = client.patch(
        f"/api/documents/{document_id}",
        json={"title": 5},
        headers={"X-CSRF-Token": client.csrf_token},
    )
    assert bad.status_code == 400

    other_id = _add_document(client)
    db.session.get(UploadedDocument, other_id).user_id = client.user_id + 1
    db.session.commit()
    assert _rename(client, other_id, "Not mine").status_code == 404
