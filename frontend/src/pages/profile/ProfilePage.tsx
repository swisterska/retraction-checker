import { useCallback, useEffect, useRef, useState } from "react";
import type { DragEvent } from "react";
import { Link } from "react-router-dom";
import { Brand } from "../../components/Brand";
import { ApiRequestError, request } from "../../shared/api";
import type {
  ScholarList,
  ScholarPublication,
  ScholarStatus,
  User,
} from "../../shared/types";

type Filter = "all" | "missing" | "checked" | "processing" | "ignored";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "missing", label: "Missing PDF" },
  { key: "checked", label: "Checked" },
  { key: "processing", label: "In progress" },
  { key: "all", label: "All" },
  { key: "ignored", label: "Hidden" },
];

const MATCH_LABELS: Record<string, string> = {
  upload: "Uploaded from this list",
  title: "Matched by paper title",
  filename: "Matched by file name",
};

async function csrfToken() {
  const csrf = await request<{ csrf_token: string }>("/csrf");
  return csrf.csrf_token;
}

function matchesFilter(item: ScholarPublication, filter: Filter) {
  if (filter === "all") return item.status !== "ignored";
  if (filter === "missing")
    return item.status === "missing" || item.status === "failed";
  return item.status === filter;
}

function ProgressRing({ value, total }: { value: number; total: number }) {
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const share = total > 0 ? value / total : 0;
  return (
    <svg
      className="scholar-ring"
      viewBox="0 0 84 84"
      role="img"
      aria-label={`${value} of ${total} papers checked`}
    >
      <circle className="scholar-ring-track" cx="42" cy="42" r={radius} />
      <circle
        className="scholar-ring-value"
        cx="42"
        cy="42"
        r={radius}
        transform="rotate(-90 42 42)"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - share)}
      />
      <text x="42" y="47" textAnchor="middle">
        {Math.round(share * 100)}%
      </text>
    </svg>
  );
}

function StatusBadge({ status }: { status: ScholarStatus }) {
  const labels: Record<ScholarStatus, string> = {
    checked: "Checked",
    processing: "Analyzing",
    missing: "PDF missing",
    failed: "Analysis failed",
    ignored: "Hidden",
  };
  const tone: Record<ScholarStatus, string> = {
    checked: "clear",
    processing: "unknown",
    missing: "missing",
    failed: "warning",
    ignored: "unknown",
  };
  return (
    <span className={`result-badge ${tone[status]}`}>
      {status === "processing" && (
        <span className="analysis-spinner small" aria-hidden="true" />
      )}
      {labels[status]}
    </span>
  );
}

export function ProfilePage({
  user,
  onLogout,
}: {
  user: User;
  onLogout: () => void;
}) {
  const [list, setList] = useState<ScholarList | null>(null);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [filter, setFilter] = useState<Filter | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [titleMismatch, setTitleMismatch] = useState<{
    item: ScholarPublication;
    file: File;
    detectedTitle: string | null;
  } | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const csvInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setList(await request<ScholarList>("/scholar/publications"));
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not load your list.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Keep polling while uploaded PDFs are still being analyzed.
  const processing = list?.summary.processing ?? 0;
  useEffect(() => {
    if (processing === 0) return;
    const interval = window.setInterval(() => void load(), 10000);
    return () => window.clearInterval(interval);
  }, [processing, load]);

  function resetNotices() {
    setMessage("");
    setError("");
  }

  async function importCsv(file?: File) {
    if (!file) return;
    resetNotices();
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setError("Please choose the .csv file exported from Google Scholar.");
      return;
    }
    setImporting(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const result = await request<ScholarList>("/scholar/import", {
        method: "POST",
        headers: { "X-CSRF-Token": await csrfToken() },
        body,
      });
      setList(result);
      setFilter(null);
      const { checked, total } = result.summary;
      setMessage(
        `Imported ${result.imported_count ?? total} publications. ${checked} of ${total} already have a reference check.`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Import failed.");
    } finally {
      setImporting(false);
    }
  }

  async function uploadPdf(
    item: ScholarPublication,
    file?: File,
    force = false,
  ) {
    if (!file) return;
    resetNotices();
    setTitleMismatch(null);
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setError(
        "This file is not a PDF. Rename it so it ends with .pdf and try again.",
      );
      return;
    }
    setBusyId(item.id);
    try {
      const body = new FormData();
      body.append("file", file);
      if (force) body.append("force", "true");
      const result = await request<ScholarList>(
        `/scholar/publications/${item.id}/upload`,
        {
          method: "POST",
          headers: { "X-CSRF-Token": await csrfToken() },
          body,
        },
      );
      setList(result);
      setMessage(
        `“${item.title}” was added to the queue. You will get an email when the report is ready.`,
      );
    } catch (cause) {
      if (
        cause instanceof ApiRequestError &&
        cause.code === "TITLE_MISMATCH"
      ) {
        const detected = cause.payload.detected_title;
        setTitleMismatch({
          item,
          file,
          detectedTitle: typeof detected === "string" ? detected : null,
        });
        return;
      }
      setError(cause instanceof Error ? cause.message : "Upload failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function setIgnored(item: ScholarPublication, ignored: boolean) {
    resetNotices();
    setBusyId(item.id);
    try {
      const result = await request<ScholarList>(
        `/scholar/publications/${item.id}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": await csrfToken(),
          },
          body: JSON.stringify({ ignored }),
        },
      );
      setList(result);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not update the list.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function removeList() {
    resetNotices();
    setConfirmRemove(false);
    try {
      const result = await request<ScholarList>("/scholar/publications", {
        method: "DELETE",
        headers: { "X-CSRF-Token": await csrfToken() },
      });
      setList(result);
      setFilter(null);
      setMessage("Your Google Scholar list was removed.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not remove the list.",
      );
    }
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    void importCsv(event.dataTransfer.files?.[0]);
  }

  const hasList = (list?.publications.length ?? 0) > 0;
  const summary = list?.summary;
  const missingCount = (summary?.missing ?? 0) + (summary?.failed ?? 0);
  const activeFilter: Filter =
    filter ?? (missingCount > 0 ? "missing" : "all");
  const counts: Record<Filter, number> = {
    all: summary?.total ?? 0,
    missing: missingCount,
    checked: summary?.checked ?? 0,
    processing: summary?.processing ?? 0,
    ignored: summary?.ignored ?? 0,
  };
  const visible =
    list?.publications.filter((item) => matchesFilter(item, activeFilter)) ??
    [];

  const csvPicker = (
    <input
      ref={csvInput}
      type="file"
      accept=".csv,text/csv"
      hidden
      onChange={(event) => {
        void importCsv(event.target.files?.[0]);
        event.currentTarget.value = "";
      }}
    />
  );

  return (
    <div className="app-shell">
      <header className="topbar">
        <Brand />
        <div className="account">
          <Link className="quiet-button" to="/">
            Workspace
          </Link>
          <Link className="quiet-button" to="/about">
            About
          </Link>
          <span>{user.email}</span>
          <button className="quiet-button" onClick={onLogout}>
            Sign out
          </button>
        </div>
      </header>

      <main className="dashboard profile">
        <Link className="back-link" to="/">
          ← Back to workspace
        </Link>
        <div className="welcome">
          <div>
            <p className="eyebrow">YOUR PROFILE</p>
            <h1>Your publications</h1>
            <p className="muted">
              Import your Google Scholar list to see which of your papers have
              already been checked, and add the ones that are still missing.
            </p>
          </div>
          <div className="welcome-icon profile-icon" aria-hidden="true">
            ❝
          </div>
        </div>

        {(message || error) && (
          <div className="profile-notices">
            {message && (
              <p className="success" role="status">
                {message}
              </p>
            )}
            {error && (
              <p className="alert" role="alert">
                {error}
              </p>
            )}
          </div>
        )}

        {csvPicker}

        {loading ? (
          <p className="empty-state">Loading your publications…</p>
        ) : !hasList ? (
          <section className="scholar-import">
            <div className="scholar-import-copy">
              <span className="scholar-logo" aria-hidden="true">
                GS
              </span>
              <div>
                <h2>Import from Google Scholar</h2>
                <p>
                  Upload the CSV file exported from your Google Scholar author
                  profile. We will compare the titles with the papers you have
                  already checked.
                </p>
              </div>
            </div>
            <ol className="scholar-steps">
              <li>
                <strong>Open your profile</strong>
                <span>
                  Go to{" "}
                  <a
                    href="https://scholar.google.com/citations"
                    target="_blank"
                    rel="noreferrer"
                  >
                    scholar.google.com/citations
                  </a>{" "}
                  and sign in.
                </span>
              </li>
              <li>
                <strong>Select your articles</strong>
                <span>
                  Tick the checkbox above the list to select all of them.
                </span>
              </li>
              <li>
                <strong>Export as CSV</strong>
                <span>
                  Click <em>Export</em>, choose <em>CSV</em> and save the file.
                </span>
              </li>
            </ol>
            <label
              className={`scholar-dropzone ${dragging ? "dragging" : ""} ${importing ? "disabled" : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
            >
              <span className="upload-icon">↑</span>
              <span>
                <strong>
                  {importing ? "Reading your list…" : "Drop the CSV file here"}
                </strong>
                <small>or click to choose a file · .csv up to 2 MB</small>
              </span>
              <input
                type="file"
                accept=".csv,text/csv"
                disabled={importing}
                onChange={(event) => {
                  void importCsv(event.target.files?.[0]);
                  event.currentTarget.value = "";
                }}
              />
            </label>
          </section>
        ) : (
          summary && (
            <>
              <section className="scholar-summary">
                <ProgressRing value={summary.checked} total={summary.total} />
                <div className="scholar-summary-copy">
                  <p className="eyebrow">GOOGLE SCHOLAR</p>
                  <h2>
                    {summary.checked} of {summary.total} papers checked
                  </h2>
                  <p>
                    {missingCount > 0
                      ? `Upload the ${missingCount} missing ${missingCount === 1 ? "PDF" : "PDFs"} to check their references.`
                      : summary.processing > 0
                        ? "Almost there: the last PDFs are being analyzed."
                        : "Every paper on your list has a reference check."}
                  </p>
                  <small>
                    {list?.source_filename}
                    {list?.imported_at &&
                      ` · imported ${new Date(list.imported_at).toLocaleDateString()}`}
                  </small>
                </div>
                <div className="scholar-summary-actions">
                  <button
                    type="button"
                    className="refresh-button"
                    disabled={importing}
                    onClick={() => csvInput.current?.click()}
                  >
                    {importing ? "Importing…" : "Import new CSV"}
                  </button>
                  <button
                    type="button"
                    className="quiet-button"
                    onClick={() => setConfirmRemove(true)}
                  >
                    Remove list
                  </button>
                </div>
              </section>

              <div className="scholar-tabs" role="tablist">
                {FILTERS.filter(
                  ({ key }) =>
                    key === "all" || key === "missing" || counts[key] > 0,
                ).map(({ key, label }) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={activeFilter === key}
                    className={activeFilter === key ? "active" : ""}
                    onClick={() => setFilter(key)}
                  >
                    {label}
                    <span>{counts[key]}</span>
                  </button>
                ))}
              </div>

              {visible.length === 0 ? (
                <div className="empty-state">
                  <span className="empty-icon">✓</span>
                  <h3>
                    {activeFilter === "missing"
                      ? "Nothing is missing"
                      : "No papers here"}
                  </h3>
                  <p>
                    {activeFilter === "missing"
                      ? "All papers on your list are checked or being analyzed."
                      : "Try another filter."}
                  </p>
                </div>
              ) : (
                <ul className="scholar-list">
                  {visible.map((item) => (
                    <li
                      key={item.id}
                      className={`scholar-row status-${item.status}`}
                    >
                      <span className="scholar-status-dot" aria-hidden="true" />
                      <div className="scholar-row-main">
                        <strong>{item.title}</strong>
                        <small>
                          {[item.authors, item.publication, item.year]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                        {item.status === "checked" && item.match_method && (
                          <small className="scholar-match">
                            {MATCH_LABELS[item.match_method]}
                            {item.document && ` · ${item.document.filename}`}
                          </small>
                        )}
                        {item.status === "failed" && (
                          <small className="scholar-error">
                            {item.job?.error_code === "GROBID_EMPTY_RESPONSE"
                              ? "No references could be read from this PDF. Try a different copy of the paper."
                              : "The analysis did not finish. Try uploading the PDF again."}
                          </small>
                        )}
                      </div>
                      <div className="scholar-row-actions">
                        <StatusBadge status={item.status} />
                        {item.status === "checked" && item.document && (
                          <Link
                            className="secondary-action"
                            to={`/documents/${item.document.id}`}
                          >
                            View report →
                          </Link>
                        )}
                        {(item.status === "missing" ||
                          item.status === "failed") && (
                          <>
                            <label
                              className={`upload-button small ${busyId === item.id ? "disabled" : ""}`}
                            >
                              {busyId === item.id
                                ? "Uploading…"
                                : item.status === "failed"
                                  ? "Try another PDF"
                                  : "Upload PDF"}
                              <input
                                type="file"
                                accept="application/pdf,.pdf"
                                disabled={busyId === item.id}
                                onChange={(event) => {
                                  void uploadPdf(item, event.target.files?.[0]);
                                  event.currentTarget.value = "";
                                }}
                              />
                            </label>
                            <button
                              type="button"
                              className="quiet-button muted-action"
                              disabled={busyId === item.id}
                              title="Hide papers that are not yours or that you don't want to check"
                              onClick={() => void setIgnored(item, true)}
                            >
                              Not mine
                            </button>
                          </>
                        )}
                        {item.status === "ignored" && (
                          <button
                            type="button"
                            className="refresh-button"
                            disabled={busyId === item.id}
                            onClick={() => void setIgnored(item, false)}
                          >
                            Restore
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )
        )}
      </main>

      {titleMismatch && (
        <div className="confirm-overlay">
          <section
            className="confirm-dialog title-check-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="title-check-title"
            aria-describedby="title-check-description"
          >
            <p className="eyebrow">CHECK THE FILE</p>
            <h2 id="title-check-title">This PDF may be a different paper</h2>
            <p id="title-check-description">
              We could not find the title of the selected paper in “
              {titleMismatch.file.name}”.
            </p>
            <dl className="title-compare">
              <div>
                <dt>Paper on your list</dt>
                <dd>{titleMismatch.item.title}</dd>
              </div>
              <div className="title-compare-found">
                <dt>Title found in the PDF</dt>
                <dd>
                  {titleMismatch.detectedTitle ?? (
                    <em>No title in the file’s details</em>
                  )}
                </dd>
              </div>
            </dl>
            <div className="confirm-actions">
              <label className="upload-button small">
                Choose another PDF
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={(event) => {
                    const item = titleMismatch.item;
                    void uploadPdf(item, event.target.files?.[0]);
                    event.currentTarget.value = "";
                  }}
                />
              </label>
              <button
                className="quiet-button"
                type="button"
                onClick={() =>
                  void uploadPdf(titleMismatch.item, titleMismatch.file, true)
                }
              >
                Upload anyway
              </button>
              <button
                className="quiet-button muted-action"
                type="button"
                onClick={() => setTitleMismatch(null)}
              >
                Cancel
              </button>
            </div>
          </section>
        </div>
      )}

      {confirmRemove && (
        <div className="confirm-overlay">
          <section
            className="confirm-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="remove-scholar-title"
            aria-describedby="remove-scholar-description"
          >
            <p className="eyebrow">GOOGLE SCHOLAR</p>
            <h2 id="remove-scholar-title">Remove your publication list?</h2>
            <p id="remove-scholar-description">
              The imported list will be removed from your profile. Your
              documents and reports stay as they are.
            </p>
            <div className="confirm-actions">
              <button
                className="quiet-button"
                type="button"
                onClick={() => setConfirmRemove(false)}
              >
                Keep it
              </button>
              <button
                className="delete-confirm-button"
                type="button"
                onClick={() => void removeList()}
              >
                Remove list
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
