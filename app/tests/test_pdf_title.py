from pathlib import Path

from pypdf import PdfWriter

from app.services.pdf_title import extract_document_title


def test_extracts_title_from_the_uploaded_paper_pdf_metadata():
    pdf_path = Path(__file__).parent / "fixtures" / "test.pdf"

    assert extract_document_title(str(pdf_path)) == (
        "ESCMID/EUCIC clinical practice guidelines on perioperative antibiotic "
        "prophylaxis in patients colonized by multidrug-resistant Gram-negative "
        "bacteria before surgery"
    )


def test_returns_none_when_pdf_has_no_title_metadata(tmp_path):
    pdf_path = tmp_path / "no-title.pdf"
    writer = PdfWriter()
    writer.add_blank_page(width=612, height=792)
    with pdf_path.open("wb") as pdf_file:
        writer.write(pdf_file)

    assert extract_document_title(str(pdf_path)) is None
