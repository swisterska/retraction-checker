"""Routes for the Google Scholar publication list on the user's profile.

The user uploads the CSV exported from their Google Scholar profile. The app
keeps the list, shows which papers already have a reference check, and lets
the user upload the missing PDFs straight from that list. Uploaded PDFs go
through the normal analysis queue.
"""

from pathlib import Path

from flask import jsonify, request
from sqlalchemy.exc import SQLAlchemyError

from app.database import db
from app.models import AnalysisJob, ScholarPublication, UploadedDocument, User, utc_now
from app.route_modules.documents import _utc_isoformat
from app.route_modules.helpers import current_user_id, login_required
from app.services.analysis_jobs import enqueue_pdf
from app.services.pdf_validation import PdfValidationError
from app.services.scholar_import import (
    ScholarCsvError,
    check_pdf_title,
    match_publications_to_documents,
    parse_scholar_csv,
)


ACTIVE_JOB_STATUSES = {"queued", "running"}


def _error(code, message, status_code):
    return jsonify({"status": "error", "code": code, "message": message}), status_code


def _document_payload(document):
    return {
        "id": document.id,
        "filename": document.filename,
        "document_title": document.document_title,
        "processing_status": document.processing_status,
    }


def _sync_pending_jobs(user_id, publications):
    """Link finished profile uploads to their documents and drop stale jobs."""
    job_ids = [item.pending_job_id for item in publications if item.pending_job_id]
    if not job_ids:
        return {}

    jobs = {
        job.id: job
        for job in AnalysisJob.query.filter(
            AnalysisJob.id.in_(job_ids),
            AnalysisJob.user_id == user_id,
        ).all()
    }
    changed = False
    for publication in publications:
        if not publication.pending_job_id:
            continue
        job = jobs.get(publication.pending_job_id)
        if job is None or job.status == "cancelled":
            publication.pending_job_id = None
            changed = True
        elif job.status == "completed":
            if job.document_id:
                publication.document_id = job.document_id
            publication.pending_job_id = None
            changed = True
    if changed:
        db.session.commit()
    return jobs


def scholar_payload(user_id):
    """Return the user's Scholar list with the check status of every paper."""
    publications = (
        ScholarPublication.query
        .filter_by(user_id=user_id)
        .order_by(ScholarPublication.year.desc().nullslast(), ScholarPublication.id)
        .all()
    )
    jobs = _sync_pending_jobs(user_id, publications)

    documents = UploadedDocument.query.filter_by(user_id=user_id).all()
    documents_by_id = {document.id: document for document in documents}

    # Drop links to documents that were deleted since.
    stale_links = False
    for publication in publications:
        if publication.document_id and publication.document_id not in documents_by_id:
            publication.document_id = None
            stale_links = True
    if stale_links:
        db.session.commit()

    linked_ids = {item.document_id for item in publications if item.document_id}
    unlinked = [
        item for item in publications
        if not item.document_id and not item.pending_job_id and not item.is_ignored
    ]
    title_matches = match_publications_to_documents(unlinked, documents, linked_ids)

    items = []
    summary = {"total": 0, "checked": 0, "processing": 0, "missing": 0, "failed": 0, "ignored": 0}
    for publication in publications:
        document, method, job = None, None, None
        if publication.is_ignored:
            status = "ignored"
        elif publication.document_id:
            document, method, status = documents_by_id[publication.document_id], "upload", "checked"
        elif publication.pending_job_id:
            job = jobs.get(publication.pending_job_id)
            status = "failed" if job is not None and job.status == "failed" else "processing"
        elif publication.id in title_matches:
            document, method = title_matches[publication.id]
            status = "checked"
        else:
            status = "missing"

        summary[status] += 1
        if status != "ignored":
            summary["total"] += 1

        items.append({
            "id": publication.id,
            "title": publication.title,
            "authors": publication.authors,
            "publication": publication.publication,
            "year": publication.year,
            "status": status,
            "match_method": method,
            "document": _document_payload(document) if document else None,
            "job": (
                {
                    "job_id": job.id,
                    "status": job.status,
                    "filename": job.filename,
                    "error_code": job.error_code,
                }
                if job is not None
                else None
            ),
        })

    first = publications[0] if publications else None
    return {
        "status": "success",
        "source_filename": first.source_filename if first else None,
        "imported_at": _utc_isoformat(max(item.imported_at for item in publications)) if publications else None,
        "summary": summary,
        "publications": items,
    }


def delete_scholar_publications(user_id):
    """Remove the user's imported Scholar list (used by account clean-up)."""
    db.session.query(ScholarPublication).filter_by(user_id=user_id).delete(
        synchronize_session=False,
    )


def register_scholar_routes(app):
    """Register routes for importing and tracking Google Scholar publications."""

    @app.route("/api/scholar/publications", methods=["GET"])
    @login_required
    def get_scholar_publications():
        return jsonify(scholar_payload(current_user_id())), 200

    @app.route("/api/scholar/import", methods=["POST"])
    @login_required
    def import_scholar_csv():
        uploaded = request.files.get("file")
        if uploaded is None or not uploaded.filename:
            return _error("FILE_MISSING", "Please choose the CSV file exported from Google Scholar.", 400)
        if Path(uploaded.filename).suffix.lower() != ".csv":
            return _error("INVALID_FILE_FORMAT", "Please upload a .csv file exported from Google Scholar.", 400)

        try:
            raw = uploaded.stream.read(2 * 1024 * 1024 + 1)
            parsed = parse_scholar_csv(raw)
        except ScholarCsvError as error:
            return _error(error.code, error.message, error.status_code)

        user_id = current_user_id()
        source_filename = Path(uploaded.filename).name[:255]
        try:
            existing = {
                item.normalized_title: item
                for item in ScholarPublication.query.filter_by(user_id=user_id).all()
            }
            kept = set()
            for entry in parsed:
                publication = existing.get(entry["normalized_title"])
                if publication is None:
                    publication = ScholarPublication(user_id=user_id, **entry)
                    db.session.add(publication)
                else:
                    # Keep links and "not mine" choices for papers seen before.
                    publication.title = entry["title"]
                    publication.authors = entry["authors"]
                    publication.publication = entry["publication"]
                    publication.year = entry["year"]
                    kept.add(entry["normalized_title"])
                publication.source_filename = source_filename
                publication.imported_at = utc_now()

            for normalized_title, publication in existing.items():
                if normalized_title not in kept:
                    db.session.delete(publication)
            db.session.commit()
        except SQLAlchemyError:
            db.session.rollback()
            app.logger.exception("Could not save the Google Scholar import.")
            return _error("DATABASE_SAVE_FAILED", "The publication list could not be saved. Please try again.", 500)

        payload = scholar_payload(user_id)
        payload["imported_count"] = len(parsed)
        return jsonify(payload), 200

    @app.route("/api/scholar/publications", methods=["DELETE"])
    @login_required
    def clear_scholar_publications():
        delete_scholar_publications(current_user_id())
        db.session.commit()
        return jsonify(scholar_payload(current_user_id())), 200

    @app.route("/api/scholar/publications/<int:publication_id>", methods=["PATCH"])
    @login_required
    def update_scholar_publication(publication_id):
        publication = ScholarPublication.query.filter_by(
            id=publication_id,
            user_id=current_user_id(),
        ).first()
        if publication is None:
            return _error("PUBLICATION_NOT_FOUND", "This publication is no longer on your list.", 404)

        data = request.get_json(silent=True)
        if not isinstance(data, dict) or not isinstance(data.get("ignored"), bool):
            return _error("INVALID_REQUEST", "Send {\"ignored\": true} or {\"ignored\": false}.", 400)

        publication.is_ignored = data["ignored"]
        db.session.commit()
        return jsonify(scholar_payload(current_user_id())), 200

    @app.route("/api/scholar/publications/<int:publication_id>/upload", methods=["POST"])
    @login_required
    def upload_scholar_publication_pdf(publication_id):
        user_id = current_user_id()
        publication = ScholarPublication.query.filter_by(
            id=publication_id,
            user_id=user_id,
        ).first()
        if publication is None:
            return _error("PUBLICATION_NOT_FOUND", "This publication is no longer on your list.", 404)
        if "file" not in request.files:
            return _error("FILE_MISSING", "Please choose a PDF file to upload.", 400)

        user = db.session.get(User, user_id)
        if user is None:
            return _error("AUTHENTICATION_REQUIRED", "Please sign in again.", 401)

        try:
            previous_job = (
                db.session.get(AnalysisJob, publication.pending_job_id)
                if publication.pending_job_id
                else None
            )
            if previous_job is not None and previous_job.status in ACTIVE_JOB_STATUSES:
                return _error("ALREADY_PROCESSING", "A PDF for this paper is already being analyzed.", 409)

            uploaded_file = request.files["file"]
            # Unless the user confirmed it, make sure the PDF is this paper.
            if request.form.get("force") != "true":
                check = check_pdf_title(
                    uploaded_file.stream,
                    publication.title,
                    uploaded_file.filename,
                )
                if check["matches"] is False:
                    return jsonify({
                        "status": "error",
                        "code": "TITLE_MISMATCH",
                        "message": "This PDF does not seem to be the selected paper.",
                        "expected_title": publication.title,
                        "detected_title": check["detected_title"],
                    }), 409

            job = enqueue_pdf(uploaded_file, user_id=user.id, email=user.email)

            # A failed earlier attempt is replaced by the new upload.
            if previous_job is not None and previous_job.status == "failed":
                Path(previous_job.pdf_path).unlink(missing_ok=True)
                db.session.delete(previous_job)
            publication.pending_job_id = job.id
            publication.document_id = None
            publication.is_ignored = False
            db.session.commit()
        except PdfValidationError as error:
            db.session.rollback()
            return _error(error.code, error.message, error.status_code)
        except Exception:
            db.session.rollback()
            app.logger.exception("Could not queue a PDF from the Scholar list.")
            return _error("ANALYSIS_FAILED", "The PDF could not be queued. Please try again.", 500)

        payload = scholar_payload(user_id)
        payload["job_id"] = job.id
        return jsonify(payload), 202
