import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { request } from "../../shared/api";
import { mergeDocuments } from "../../shared/helpers";
import type { Document, User } from "../../shared/types";
import { Brand } from "../../components/Brand";

export function DashboardPage({
  user,
  onLogout,
  error,
  setError,
}: {
  user: User;
  onLogout: () => void;
  error: string;
  setError: (value: string) => void;
}) {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [documentToDelete, setDocumentToDelete] = useState<Document | null>(
    null,
  );
  const [message, setMessage] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [documentQuery, setDocumentQuery] = useState("");
  const [manageDocuments, setManageDocuments] = useState(false);
  const [selectedDocuments, setSelectedDocuments] = useState<number[]>([]);
  const [watchList, setWatchList] = useState<number[]>([]);
  const [refreshingId, setRefreshingId] = useState<number | null>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const [savingTitle, setSavingTitle] = useState(false);
  const navigate = useNavigate();
  const [accountAction, setAccountAction] = useState<
    "email" | "password" | "clear" | "delete" | null
  >(null);
  const [accountForm, setAccountForm] = useState({
    current_password: "",
    new_email: "",
    new_password: "",
  });
  const [jobToCancel, setJobToCancel] = useState<{
    job_id: string;
    filename: string;
    status?: "queued" | "running" | "failed";
  } | null>(null);
  const [activeJobs, setActiveJobs] = useState<
    {
      job_id: string;
      filename: string;
      status: "queued" | "running" | "failed";
      error_code?: string;
    }[]
  >([]);

  const visibleDocuments = documents.filter((doc) =>
    `${doc.title || ""} ${doc.filename} ${doc.document_title || ""}`
      .toLowerCase()
      .includes(documentQuery.trim().toLowerCase()),
  );

  const load = useCallback(async () => {
    try {
      const [documentsResult, watchListResult] = await Promise.all([
        request<{ documents: Document[] }>("/documents"),
        request<{ watchlist: number[] }>("/documents/watchlist"),
      ]);
      setDocuments((current) =>
        mergeDocuments(current, documentsResult.documents),
      );
      setWatchList(watchListResult.watchlist ?? []);
    } catch (cause) {
      setUploadError(
        cause instanceof Error ? cause.message : "Could not load documents.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let hadJobs = false;
    const refreshJobs = async () => {
      try {
        const result = await request<{
          jobs: {
            job_id: string;
            filename: string;
            status: "queued" | "running" | "failed";
            error_code?: string;
          }[];
        }>("/jobs");
        if (!active) return;
        setActiveJobs(result.jobs);
        if (hadJobs && result.jobs.length === 0) await load();
        hadJobs = result.jobs.length > 0;
      } catch {
        // The document list remains usable if the status refresh is unavailable.
      }
    };
    void refreshJobs();
    const interval = window.setInterval(() => void refreshJobs(), 15000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [load]);

  useEffect(() => {
    void load();
  }, [load]);
  async function upload(file?: File) {
    if (!file) return;
    const filename = file.name || "";
    if (!filename.toLowerCase().endsWith(".pdf")) {
      setUploadError(
        "This file is not a PDF. Rename it so it ends with .pdf and try again.",
      );
      return;
    }
    setUploadError("");
    setMessage("");
    setError("");
    setUploading(true);
    try {
      const csrf = await request<{ csrf_token: string }>("/csrf");
      const body = new FormData();
      body.append("file", file);
      await request<{ filename: string; job_id: string }>("/jobs", {
        method: "POST",
        headers: { "X-CSRF-Token": csrf.csrf_token },
        body,
      });
      void load();
    } catch (cause) {
      setUploadError(cause instanceof Error ? cause.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  function startEditing(document: Document) {
    setEditingId(document.id);
    setTitleDraft(document.title || "");
  }

  async function saveTitle(document: Document, value: string) {
    const title = value.trim();
    setEditingId(null);
    if (title === (document.title || "").trim()) return;
    setUploadError("");
    setSavingTitle(true);
    try {
      const csrf = await request<{ csrf_token: string }>("/csrf");
      const result = await request<{ title: string; custom_title: string | null }>(
        `/documents/${document.id}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": csrf.csrf_token,
          },
          body: JSON.stringify({ title }),
        },
      );
      setDocuments((current) =>
        current.map((item) =>
          item.id === document.id
            ? { ...item, title: result.title, custom_title: result.custom_title }
            : item,
        ),
      );
      setMessage(title ? "Title updated." : "Title reset to the automatic one.");
    } catch (cause) {
      setUploadError(
        cause instanceof Error ? cause.message : "Could not rename this document.",
      );
    } finally {
      setSavingTitle(false);
    }
  }

  async function deleteAnalysis(document: Document) {
    setUploadError("");
    setMessage("");
    setDeletingId(document.id);
    const removedDocumentId = document.id;
    const removedFilename = document.filename;

    setDocuments((current) =>
      current.filter((item) => item.id !== removedDocumentId),
    );
    setWatchList((current) =>
      current.filter((item) => item !== removedDocumentId),
    );

    try {
      const csrf = await request<{ csrf_token: string }>("/csrf");
      await request(`/documents/${removedDocumentId}`, {
        method: "DELETE",
        headers: { "X-CSRF-Token": csrf.csrf_token },
      });
      setMessage(`Deleted ${removedFilename}.`);
    } catch (cause) {
      setDocuments((current) => {
        const restored = current.some((item) => item.id === removedDocumentId)
          ? current
          : [...current, document];
        return restored.sort(
          (left, right) =>
            new Date(right.upload_date).getTime() -
            new Date(left.upload_date).getTime(),
        );
      });
      setWatchList((current) =>
        current.includes(removedDocumentId)
          ? current
          : [...current, removedDocumentId],
      );
      setUploadError(
        cause instanceof Error ? cause.message : "Could not delete analysis.",
      );
    } finally {
      setDeletingId(null);
    }
  }

  async function cancelJob(job: { job_id: string; filename: string }) {
    setUploadError("");
    setMessage("");
    setJobToCancel(null);
    try {
      const csrf = await request<{ csrf_token: string }>("/csrf");
      await request(`/jobs/${job.job_id}`, {
        method: "DELETE",
        headers: { "X-CSRF-Token": csrf.csrf_token },
      });
      setActiveJobs((current) =>
        current.filter((item) => item.job_id !== job.job_id),
      );
      setMessage(`Removed ${job.filename} from the queue.`);
    } catch (cause) {
      setUploadError(
        cause instanceof Error ? cause.message : "Could not cancel this job.",
      );
    }
  }

  async function refreshDocument(documentId: number) {
    setUploadError("");
    setMessage("");
    setRefreshingId(documentId);
    try {
      const csrf = await request<{ csrf_token: string }>("/csrf");
      const result = await request<{ message?: string }>(
        `/documents/${documentId}/refresh`,
        {
          method: "POST",
          headers: { "X-CSRF-Token": csrf.csrf_token },
        },
      );
      setMessage(result.message || "Document checks refreshed.");
      await load();
    } catch (cause) {
      setUploadError(
        cause instanceof Error
          ? cause.message
          : "Could not refresh this document.",
      );
    } finally {
      setRefreshingId(null);
    }
  }

  async function deleteSelectedDocuments() {
    if (selectedDocuments.length === 0) return;

    const batch = documents.filter((doc) => selectedDocuments.includes(doc.id));
    const batchIds = batch.map((doc) => doc.id);

    setUploadError("");
    setMessage("");
    setDocuments((current) =>
      current.filter((document) => !batchIds.includes(document.id)),
    );
    setWatchList((current) =>
      current.filter((documentId) => !batchIds.includes(documentId)),
    );
    setSelectedDocuments([]);
    setManageDocuments(false);

    try {
      const csrf = await request<{ csrf_token: string }>("/csrf");
      await Promise.all(
        batchIds.map((documentId) =>
          request(`/documents/${documentId}`, {
            method: "DELETE",
            headers: { "X-CSRF-Token": csrf.csrf_token },
          }),
        ),
      );
      setMessage(
        `Deleted ${batch.length} ${batch.length === 1 ? "document" : "documents"}.`,
      );
    } catch (cause) {
      setDocuments((current) => mergeDocuments(current, batch));
      setWatchList((current) => [...new Set([...current, ...batchIds])]);
      setSelectedDocuments(batchIds);
      setManageDocuments(true);
      setUploadError(
        cause instanceof Error
          ? cause.message
          : "Could not delete selected documents.",
      );
    }
  }

  async function toggleWatchList(documentId: number) {
    const isCurrentlyWatched = watchList.includes(documentId);
    setWatchList((current) => {
      if (current.includes(documentId)) {
        return current.filter((id) => id !== documentId);
      }
      return [...current, documentId];
    });

    try {
      const csrf = await request<{ csrf_token: string }>("/csrf");
      await request(`/documents/${documentId}/watch`, {
        method: isCurrentlyWatched ? "DELETE" : "POST",
        headers: { "X-CSRF-Token": csrf.csrf_token },
      });
    } catch (cause) {
      setWatchList((current) => {
        if (isCurrentlyWatched) {
          return current.includes(documentId)
            ? current
            : [...current, documentId];
        }
        return current.filter((id) => id !== documentId);
      });
      setUploadError(
        cause instanceof Error ? cause.message : "Could not update watch list.",
      );
    }
  }

  async function submitAccountAction(event: FormEvent) {
    event.preventDefault();
    if (!accountAction) return;

    setUploadError("");
    setMessage("");

    try {
      const csrf = await request<{ csrf_token: string }>("/csrf");

      if (accountAction === "email") {
        const newEmail = accountForm.new_email.trim();
        if (!accountForm.current_password.trim()) {
          throw new Error("Current password is required.");
        }
        if (!newEmail) {
          throw new Error("A new email is required.");
        }
        const result = await request<{ message: string }>("/account/email", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": csrf.csrf_token,
          },
          body: JSON.stringify({
            current_password: accountForm.current_password,
            new_email: newEmail,
          }),
        });
        setMessage(result.message);
        window.location.reload();
      }

      if (accountAction === "password") {
        const newPassword = accountForm.new_password.trim();
        if (!accountForm.current_password.trim()) {
          throw new Error("Current password is required.");
        }
        if (!newPassword) {
          throw new Error("A new password is required.");
        }
        const result = await request<{ message: string }>("/account/password", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": csrf.csrf_token,
          },
          body: JSON.stringify({
            current_password: accountForm.current_password,
            new_password: newPassword,
          }),
        });
        setMessage(result.message);
      }

      if (accountAction === "clear") {
        if (!accountForm.current_password.trim()) {
          throw new Error("Current password is required.");
        }
        const result = await request<{ message: string }>(
          "/account/clear-history",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-CSRF-Token": csrf.csrf_token,
            },
            body: JSON.stringify({
              current_password: accountForm.current_password,
            }),
          },
        );
        setMessage(result.message);
        await load();
      }

      if (accountAction === "delete") {
        if (!accountForm.current_password.trim()) {
          throw new Error("Current password is required.");
        }
        const confirmed = window.confirm(
          "This will permanently delete your account and all saved history. Continue?",
        );
        if (!confirmed) return;
        const result = await request<{ message: string }>("/account", {
          method: "DELETE",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": csrf.csrf_token,
          },
          body: JSON.stringify({
            current_password: accountForm.current_password,
          }),
        });
        setMessage(result.message);
        onLogout();
      }

      setAccountForm({ current_password: "", new_email: "", new_password: "" });
      setAccountAction(null);
      setAccountMenuOpen(false);
    } catch (cause) {
      setUploadError(
        cause instanceof Error
          ? cause.message
          : "Could not update account settings.",
      );
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <Brand />
        <div className="account">
          <Link className="quiet-button" to="/profile">
            Profile
          </Link>
          <Link className="quiet-button" to="/about">
            About
          </Link>
          <button
            type="button"
            className="account-management-button"
            onClick={() => setAccountMenuOpen((current) => !current)}
          >
            Manage account
          </button>
          <span>{user.email}</span>
          <button className="quiet-button" onClick={onLogout}>
            Sign out
          </button>
        </div>
      </header>
      {accountMenuOpen && (
        <div className="account-panel-shell">
          <div className="account-panel">
            <div className="account-panel-header">
              <p className="eyebrow">ACCOUNT</p>
              <button
                type="button"
                className="quiet-button"
                onClick={() => setAccountMenuOpen(false)}
              >
                Close
              </button>
            </div>
            <div className="account-action-buttons">
              <button type="button" onClick={() => setAccountAction("email")}>
                Change email
              </button>
              <button
                type="button"
                onClick={() => setAccountAction("password")}
              >
                Change password
              </button>
              <button type="button" onClick={() => setAccountAction("clear")}>
                Clear history
              </button>
              <button
                type="button"
                className="danger-button"
                onClick={() => setAccountAction("delete")}
              >
                Delete account
              </button>
            </div>
            {accountAction && (
              <form className="account-form" onSubmit={submitAccountAction}>
                <label>
                  Current password
                  <input
                    type="password"
                    value={accountForm.current_password}
                    onChange={(event) =>
                      setAccountForm((current) => ({
                        ...current,
                        current_password: event.target.value,
                      }))
                    }
                    placeholder="Enter your current password"
                  />
                </label>
                {accountAction === "email" && (
                  <label>
                    New email
                    <input
                      type="email"
                      value={accountForm.new_email}
                      onChange={(event) =>
                        setAccountForm((current) => ({
                          ...current,
                          new_email: event.target.value,
                        }))
                      }
                      placeholder="new.email@example.com"
                    />
                  </label>
                )}
                {accountAction === "password" && (
                  <label>
                    New password
                    <input
                      type="password"
                      value={accountForm.new_password}
                      onChange={(event) =>
                        setAccountForm((current) => ({
                          ...current,
                          new_password: event.target.value,
                        }))
                      }
                      placeholder="At least 12 characters"
                    />
                  </label>
                )}
                <div className="account-form-actions">
                  <button
                    type="button"
                    className="quiet-button"
                    onClick={() => setAccountAction(null)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="primary-button">
                    {accountAction === "email" && "Update email"}
                    {accountAction === "password" && "Update password"}
                    {accountAction === "clear" && "Clear history"}
                    {accountAction === "delete" && "Delete account"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
      <main className="dashboard">
        <div className="welcome">
          <div>
            <p className="eyebrow">YOUR WORKSPACE</p>
            <h1>Reference checks</h1>
            <p className="muted">
              Find out whether the sources in your paper have been retracted.
            </p>
          </div>
          <div className="welcome-icon">⌕</div>
        </div>
        <section className="upload-panel">
          <div className="upload-copy">
            <span className="upload-icon">↑</span>
            <div>
              <h2>Check a paper</h2>
              <p>Upload a PDF to extract and check its references.</p>
            </div>
          </div>
          <label className={`upload-button ${uploading ? "disabled" : ""}`}>
            {uploading ? "Analyzing PDF…" : "Choose a PDF"}
            <input
              type="file"
              accept="application/pdf,.pdf"
              disabled={uploading}
              onChange={(e) => {
                void upload(e.target.files?.[0]);
                e.currentTarget.value = "";
              }}
            />
          </label>
          <small>PDF files only · Maximum 16 MB</small>
          {message && (
            <p className="success" role="status">
              {message}
            </p>
          )}
          {(uploadError || error) && (
            <p className="alert" role="alert">
              {uploadError || error}
            </p>
          )}
        </section>
        {activeJobs.length > 0 && (
          <section className="job-list" aria-live="polite">
            {activeJobs.map((job) => (
              <div className="queue-item" key={job.job_id}>
                <p>
                  {job.status === "failed" ? (
                    <>
                      Analysis failed for <strong>{job.filename}</strong>.
                      {job.error_code === "GROBID_EMPTY_RESPONSE" && (
                        <span>
                          {" "}
                          GROBID did not return a valid PDF reference list. This
                          usually means the file is not a readable PDF or has no
                          extractable references.
                        </span>
                      )}
                      {job.error_code !== "GROBID_EMPTY_RESPONSE" &&
                        job.error_code && (
                          <span> Error code: {job.error_code}.</span>
                        )}
                    </>
                  ) : job.status === "queued" ? (
                    <>
                      Waiting in queue: <strong>{job.filename}</strong>.
                    </>
                  ) : (
                    <>
                      <strong>{job.filename}</strong>
                      <span className="analysis-progress" role="status">
                        <span
                          className="analysis-spinner"
                          aria-hidden="true"
                        />
                        <span>
                          Analyzing your paper
                          <span className="analysis-dots" aria-hidden="true">
                            <span>.</span>
                            <span>.</span>
                            <span>.</span>
                          </span>
                        </span>
                      </span>
                    </>
                  )}
                </p>
                <button
                  type="button"
                  className="queue-cancel-button"
                  aria-label={
                    job.status === "failed"
                      ? `Dismiss ${job.filename} error`
                      : `Cancel ${job.filename}`
                  }
                  onClick={() => setJobToCancel(job)}
                >
                  {job.status === "failed" ? "Dismiss" : "×"}
                </button>
              </div>
            ))}
          </section>
        )}
        <section className="history">
          <div className="section-heading">
            <div>
              <p className="eyebrow">RECENT ACTIVITY</p>
              <h2>Your documents</h2>
            </div>
            <span className="count-pill">
              {documents.length}{" "}
              {documents.length === 1 ? "document" : "documents"}
            </span>
          </div>
          {watchList.length > 0 && (
            <div className="watchlist-panel">
              <div className="watchlist-header">
                <p className="eyebrow">WATCH LIST</p>
                <span className="count-pill">{watchList.length}</span>
              </div>
              <div className="watchlist-items">
                {documents
                  .filter((doc) => watchList.includes(doc.id))
                  .map((doc) => (
                    <Link
                      key={doc.id}
                      to={`/documents/${doc.id}`}
                      className="watchlist-item"
                    >
                      {doc.title || doc.filename}
                    </Link>
                  ))}
              </div>
            </div>
          )}
          {loading ? (
            <p className="empty-state">Loading your documents…</p>
          ) : (
            <>
              <div className="document-search-wrap">
                <input
                  type="search"
                  className="document-search"
                  value={documentQuery}
                  onChange={(event) => setDocumentQuery(event.target.value)}
                  placeholder="Search by title or file name"
                  aria-label="Search by title or file name"
                />
                <button
                  type="button"
                  className="manage-documents-button"
                  onClick={() => setManageDocuments((current) => !current)}
                >
                  {manageDocuments ? "Close manage" : "Manage documents"}
                </button>
              </div>
              {manageDocuments && (
                <div className="document-management-bar">
                  <label className="selection-toggle">
                    <input
                      type="checkbox"
                      checked={
                        visibleDocuments.length > 0 &&
                        visibleDocuments.every((doc) =>
                          selectedDocuments.includes(doc.id),
                        )
                      }
                      onChange={() => {
                        const visibleIds = visibleDocuments.map(
                          (doc) => doc.id,
                        );
                        setSelectedDocuments((current) => {
                          const allSelected = visibleIds.every((id) =>
                            current.includes(id),
                          );
                          if (allSelected) {
                            return current.filter(
                              (id) => !visibleIds.includes(id),
                            );
                          }
                          return [...new Set([...current, ...visibleIds])];
                        });
                      }}
                    />
                    Select visible
                  </label>
                  <button
                    type="button"
                    className="bulk-delete-button"
                    disabled={selectedDocuments.length === 0}
                    onClick={() => void deleteSelectedDocuments()}
                  >
                    Delete all ({selectedDocuments.length})
                  </button>
                </div>
              )}
              {visibleDocuments.length === 0 ? (
                <div className="empty-state">
                  <span className="empty-icon">⌕</span>
                  <h3>No matching documents</h3>
                  <p>Try a different file name.</p>
                </div>
              ) : (
                <div className="document-list">
                  {visibleDocuments.map((doc) => (
                    <div
                      className={`document-row ${manageDocuments ? "selection-mode" : ""}`}
                      key={doc.id}
                    >
                      {manageDocuments && (
                        <label className="document-checkbox">
                          <input
                            type="checkbox"
                            checked={selectedDocuments.includes(doc.id)}
                            onChange={() =>
                              setSelectedDocuments((current) =>
                                current.includes(doc.id)
                                  ? current.filter((id) => id !== doc.id)
                                  : [...current, doc.id],
                              )
                            }
                          />
                        </label>
                      )}
                      <div
                        className="document-row-open"
                        onClick={(event) => {
                          const target = event.target as HTMLElement;
                          if (
                            editingId === doc.id ||
                            target.closest("button, a, input, form")
                          )
                            return;
                          navigate(`/documents/${doc.id}`);
                        }}
                      >
                        <span className="pdf-icon" aria-hidden="true">PDF</span>
                        <span className="document-name">
                          {editingId === doc.id ? (
                            <form
                              className="title-edit"
                              onSubmit={(event) => {
                                event.preventDefault();
                                void saveTitle(doc, titleDraft);
                              }}
                            >
                              <input
                                autoFocus
                                value={titleDraft}
                                maxLength={300}
                                aria-label={`New title for ${doc.filename}`}
                                placeholder="Leave empty to use the automatic title"
                                onChange={(event) => setTitleDraft(event.target.value)}
                                onKeyDown={(event) => {
                                  if (event.key === "Escape") setEditingId(null);
                                }}
                              />
                              <button type="submit" className="title-save">
                                Save
                              </button>
                              <button
                                type="button"
                                className="title-cancel"
                                onClick={() => setEditingId(null)}
                              >
                                Cancel
                              </button>
                            </form>
                          ) : (
                            <span className="document-title-line">
                              <Link
                                className="document-title-link"
                                to={`/documents/${doc.id}`}
                                title={doc.title}
                              >
                                {doc.title || doc.filename}
                              </Link>
                              <span className="file-name-tip">
                                <button
                                  type="button"
                                  className="title-tool"
                                  aria-label={`File name: ${doc.filename}`}
                                  aria-describedby={`file-name-${doc.id}`}
                                >
                                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                                    <path d="M14 3v5h5" />
                                  </svg>
                                </button>
                                <span
                                  className="file-name-label"
                                  role="tooltip"
                                  id={`file-name-${doc.id}`}
                                >
                                  {doc.filename}
                                </span>
                              </span>
                              <button
                                type="button"
                                className="title-tool"
                                aria-label={`Rename ${doc.title || doc.filename}`}
                                title="Rename"
                                disabled={savingTitle}
                                onClick={() => startEditing(doc)}
                              >
                                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <path d="M12 20h9" />
                                  <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
                                </svg>
                              </button>
                            </span>
                          )}
                          <small>
                            {new Date(doc.upload_date).toLocaleDateString()} ·{" "}
                            {doc.total_references} references
                            {doc.custom_title && " · renamed"}
                          </small>
                        </span>
                        <span
                          className={
                            doc.retracted_references
                              ? "result-badge warning"
                              : "result-badge clear"
                          }
                        >
                          {doc.retracted_references
                            ? `${doc.retracted_references} retracted`
                            : "No retractions"}
                        </span>
                        <span className="row-arrow" aria-hidden="true">→</span>
                      </div>
                      <div className="document-actions">
                        <button
                          className="watch-button"
                          type="button"
                          aria-label={
                            watchList.includes(doc.id)
                              ? `Remove ${doc.filename} from watch list`
                              : `Add ${doc.filename} to watch list`
                          }
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            toggleWatchList(doc.id);
                          }}
                        >
                          {watchList.includes(doc.id) ? "★" : "☆"}
                        </button>
                        <button
                          className="refresh-button"
                          type="button"
                          disabled={refreshingId === doc.id}
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            void refreshDocument(doc.id);
                          }}
                        >
                          {refreshingId === doc.id ? "Refreshing…" : "Refresh"}
                        </button>
                        <button
                          className="delete-button"
                          type="button"
                          disabled={deletingId === doc.id}
                          aria-label={`Delete ${doc.filename}`}
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            setDocumentToDelete(doc);
                          }}
                        >
                          {deletingId === doc.id ? "Deleting…" : "Delete"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      </main>
      {jobToCancel && (
        <div className="confirm-overlay">
          <section
            className="confirm-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-job-title"
            aria-describedby="cancel-job-description"
          >
            <p className="eyebrow">
              {jobToCancel.status === "failed"
                ? "FAILED ANALYSIS"
                : "CANCEL ANALYSIS"}
            </p>
            <h2 id="cancel-job-title">
              {jobToCancel.status === "failed"
                ? "Dismiss this failed analysis?"
                : "Remove this file from the queue?"}
            </h2>
            <p id="cancel-job-description">
              {jobToCancel.status === "failed"
                ? `The saved error for “${jobToCancel.filename}” will be cleared from this list.`
                : `“${jobToCancel.filename}” will be removed from the current analysis queue.`}
            </p>
            <div className="confirm-actions">
              <button
                className="quiet-button"
                type="button"
                onClick={() => setJobToCancel(null)}
              >
                Keep it
              </button>
              <button
                className="delete-confirm-button"
                type="button"
                onClick={() => void cancelJob(jobToCancel)}
              >
                {jobToCancel.status === "failed"
                  ? "Dismiss error"
                  : "Remove file"}
              </button>
            </div>
          </section>
        </div>
      )}
      {documentToDelete && (
        <div className="confirm-overlay">
          <section
            className="confirm-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-dialog-title"
            aria-describedby="delete-dialog-description"
          >
            <p className="eyebrow">REMOVE REPORT</p>
            <h2 id="delete-dialog-title">Delete this analysis?</h2>
            <p id="delete-dialog-description">
              “{documentToDelete.filename}” and its report will be permanently
              deleted.
            </p>
            <div className="confirm-actions">
              <button
                className="quiet-button"
                type="button"
                onClick={() => setDocumentToDelete(null)}
              >
                Cancel
              </button>
              <button
                className="delete-confirm-button"
                type="button"
                disabled={deletingId === documentToDelete.id}
                onClick={() => {
                  const document = documentToDelete;
                  setDocumentToDelete(null);
                  void deleteAnalysis(document);
                }}
              >
                Delete report
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
