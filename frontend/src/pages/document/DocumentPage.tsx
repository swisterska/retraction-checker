import { useCallback, useEffect, useState } from "react";
import {
  Link,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { request } from "../../shared/api";
import {
  formatTimestamp,
  verificationClass,
  verificationInfo,
  verificationLabel,
  hasExpressionOfConcern,
} from "../../shared/helpers";
import type { AnalysisReport, Finding } from "../../shared/types";
import { filterFindings, searchFindings, sortFindings } from "../../resultsFilter";
import type { ResultsFilter, ResultsSort } from "../../resultsFilter";
import { Brand } from "../../components/Brand";
import { YearChart, matchesYear } from "../../components/YearChart";
import type { YearSelection } from "../../components/YearChart";

export function DocumentPage({ guest = false }: { guest?: boolean }) {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const accessToken = searchParams.get("access") || "";
  const [data, setData] = useState<AnalysisReport | null>(null);
  const [error, setError] = useState("");
  const [jobStatus, setJobStatus] = useState("");
  const [resultFilter, setResultFilter] = useState<ResultsFilter[]>(["all"]);
  const [showStatusHelp, setShowStatusHelp] = useState(false);
  const [watchList, setWatchList] = useState<number[]>([]);
  const [refreshingReport, setRefreshingReport] = useState(false);
  const [referenceQuery, setReferenceQuery] = useState("");
  const [yearFilter, setYearFilter] = useState<YearSelection | null>(null);
  const [sortMode, setSortMode] = useState<ResultsSort>("year_desc");
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [expandedReferenceIds, setExpandedReferenceIds] = useState<number[]>([]);
  const [copiedReferenceId, setCopiedReferenceId] = useState<number | null>(
    null,
  );

  const copyReferenceSearchText = async (item: Finding) => {
    const title = item.title?.trim();
    const authors = item.authors?.trim();
    const year = item.year ? String(item.year) : "";
    const doi = item.doi?.trim();

    const parts = [title, authors, year, doi ? `DOI: ${doi}` : null].filter(
      Boolean,
    ) as string[];

    const value = parts.length ? parts.join(". ") : "";
    if (!value) return;

    try {
      await navigator.clipboard.writeText(value);
      setCopiedReferenceId(item.reference_id);
      window.setTimeout(() => {
        setCopiedReferenceId((current) =>
          current === item.reference_id ? null : current,
        );
      }, 1200);
    } catch {
      // no-op: clipboard access is optional for this quick helper
    }
  };

  const refreshResults = useCallback(async () => {
    if (!id) return;
    try {
      if (!guest) {
        setRefreshingReport(true);
        const csrf = await request<{ csrf_token: string }>("/csrf");
        await request(`/documents/${id}/refresh`, {
          method: "POST",
          headers: { "X-CSRF-Token": csrf.csrf_token },
        });
      }
      if (guest) {
        const query = accessToken
          ? `?access=${encodeURIComponent(accessToken)}`
          : "";
        const result = await request<{
          status: string;
          report?: AnalysisReport;
          error_code?: string;
        }>(`/guest/reports/${id}${query}`);
        setJobStatus(result.status);
        if (result.status === "completed" && result.report)
          setData(result.report);
        else if (result.status === "failed")
          setError(
            result.error_code === "NO_REFERENCES_FOUND"
              ? "No references were found in this PDF."
              : "The analysis could not be completed. Check your email for an update.",
          );
        return;
      }

      const result = await request<AnalysisReport>(`/documents/${id}/results`);
      setData(result);
      setError("");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not refresh results.",
      );
    } finally {
      setRefreshingReport(false);
    }
  }, [accessToken, guest, id]);

  useEffect(() => {
    if (guest) {
      setWatchList([]);
      return;
    }

    let alive = true;
    const loadWatchList = async () => {
      try {
        const data = await request<{ watchlist: number[] }>(
          "/documents/watchlist",
        );
        if (alive) setWatchList(data.watchlist ?? []);
      } catch {
        if (alive) setWatchList([]);
      }
    };
    void loadWatchList();
    return () => {
      alive = false;
    };
  }, [guest]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        if (guest) {
          const query = accessToken
            ? `?access=${encodeURIComponent(accessToken)}`
            : "";
          const result = await request<{
            status: string;
            report?: AnalysisReport;
            error_code?: string;
          }>(`/guest/reports/${id}${query}`);
          if (!alive) return;
          setJobStatus(result.status);
          if (result.status === "completed" && result.report)
            setData(result.report);
          else if (result.status === "failed")
            setError(
              result.error_code === "NO_REFERENCES_FOUND"
                ? "No references were found in this PDF."
                : "The analysis could not be completed. Check your email for an update.",
            );
        } else {
          const result = await request<AnalysisReport>(
            `/documents/${id}/results`,
          );
          if (alive) setData(result);
        }
      } catch (cause) {
        if (alive)
          setError(
            cause instanceof Error ? cause.message : "Could not load results.",
          );
      }
    };
    void load();
    const interval = guest
      ? window.setInterval(() => void load(), 3000)
      : undefined;
    return () => {
      alive = false;
      if (interval) window.clearInterval(interval);
    };
  }, [guest, id, accessToken]);
  if (error)
    return (
      <div className="app-shell">
        <header className="topbar">
          <Brand />
        </header>
        <main className="dashboard">
          <Link to="/" className="back-link">
            {guest ? "← Back to Retraction Checker" : "← Back to documents"}
          </Link>
          <p className="alert">{error}</p>
        </main>
      </div>
    );
  if (!data)
    return (
      <main className="center-screen">
        <p>
          {jobStatus === "running"
            ? "Analysis is running. This page will update when it is ready."
            : "Your report is queued. This page will update when it is ready."}
        </p>
      </main>
    );
  const filterOptions: Array<{ value: ResultsFilter; label: string }> = [
    { value: "all", label: "All references" },
    { value: "retracted", label: "Retracted" },
    { value: "concern", label: "Expression of concern" },
    { value: "verified", label: "Verified" },
    { value: "unchecked", label: "Couldn’t be checked automatically" },
    { value: "missing_doi", label: "Missing DOI" },
    { value: "not_verified", label: "No retraction notice found" },
  ];

  const sortOptions: Array<{ value: ResultsSort; label: string }> = [
    { value: "year_desc", label: "Year: newest first" },
    { value: "year_asc", label: "Year: oldest first" },
    { value: "title_asc", label: "Title: A to Z" },
    { value: "title_desc", label: "Title: Z to A" },
  ];
  const uncheckedCount = data.results.filter(
    (item) =>
      item.is_retracted !== true &&
      !hasExpressionOfConcern(item) &&
      (item.verification_status === "missing_doi" ||
        item.verification_status === "not_verified"),
  ).length;
  const findings = filterFindings(data.results, resultFilter).filter(
    (item) => yearFilter === null || matchesYear(item, yearFilter),
  );
  const matchingFindings = sortFindings(
    searchFindings(findings, referenceQuery),
    sortMode,
  );
  return (
    <div className="app-shell">
      <header className="topbar">
        <Brand />
      </header>
      <main className="dashboard">
        <Link to="/" className="back-link">
          {guest ? "← Retraction Checker" : "← All documents"}
        </Link>
        <p className="eyebrow">ANALYSIS REPORT</p>
        <h1 className="result-title">
          {data.document.title || data.document.filename}
        </h1>
        {data.document.title && data.document.title !== data.document.filename && (
          <p className="result-filename">{data.document.filename}</p>
        )}
        {guest ? (
          <p className="muted">
            Analyzed {formatTimestamp(data.document.upload_date)}
          </p>
        ) : (
          <div className="document-timestamps">
            <p>
              <strong>Added:</strong>{" "}
              {formatTimestamp(data.document.upload_date)}
            </p>
            <p>
              <strong>Last check:</strong>{" "}
              {formatTimestamp(data.document.last_checked_at)}
            </p>
            {id && watchList.includes(Number(id)) && (
              <p className="muted">
                On your watch list · checked daily at 7:00 a.m.
              </p>
            )}
          </div>
        )}
        <section className="summary-grid">
          <div className="summary-card">
            <span>References checked</span>
            <strong>{data.total_references}</strong>
          </div>
          <div
            className={`summary-card ${data.retracted_references ? "summary-warning" : "summary-clear"}`}
          >
            <span>Retracted references</span>
            <strong>{data.retracted_references}</strong>
          </div>
          <button
            type="button"
            className={`summary-card summary-card-action ${resultFilter.includes("unchecked") ? "summary-selected" : ""}`}
            aria-pressed={resultFilter.includes("unchecked")}
            onClick={() =>
              setResultFilter((current) =>
                current.includes("unchecked") ? ["all"] : ["unchecked"],
              )
            }
          >
            <span>Couldn’t be checked automatically</span>
            <strong>{uncheckedCount}</strong>
          </button>
        </section>
        <YearChart
          findings={data.results}
          selected={yearFilter}
          onSelect={(selection) => {
            setYearFilter(selection);
            if (selection) {
              window.requestAnimationFrame(() =>
                document
                  .getElementById("findings-heading")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" }),
              );
            }
          }}
        />
        <div className="section-heading result-heading">
          <div>
            <p className="eyebrow">REFERENCE DETAILS</p>
            <h2 id="findings-heading">Findings</h2>
          </div>
          <div className="result-actions">
            <button
              type="button"
              className="refresh-button"
              disabled={refreshingReport}
              onClick={() => void refreshResults()}
            >
              {refreshingReport ? "Refreshing…" : "Refresh"}
            </button>
            {!guest && (
              <button
                type="button"
                className="watch-button large"
                aria-label={
                  id && watchList.includes(Number(id))
                    ? "Remove this document from watch list"
                    : "Add this document to watch list"
                }
                onClick={async () => {
                  if (!id) return;
                  const value = Number(id);
                  const isCurrentlyWatched = watchList.includes(value);
                  setWatchList((current) => {
                    if (current.includes(value)) {
                      return current.filter((item) => item !== value);
                    }
                    return [...current, value];
                  });

                  try {
                    const csrf = await request<{ csrf_token: string }>("/csrf");
                    await request(`/documents/${value}/watch`, {
                      method: isCurrentlyWatched ? "DELETE" : "POST",
                      headers: { "X-CSRF-Token": csrf.csrf_token },
                    });
                  } catch {
                    setWatchList((current) => {
                      if (isCurrentlyWatched) {
                        return current.includes(value)
                          ? current
                          : [...current, value];
                      }
                      return current.filter((item) => item !== value);
                    });
                  }
                }}
              >
                {id && watchList.includes(Number(id)) ? "★" : "☆"}
              </button>
            )}
          </div>
        </div>
        <div className="filter-panel">
          <div className="filter-header-row">
            <div className="filter-options">
              {filterOptions.map((option) => {
                const checked = resultFilter.includes(option.value);
                return (
                  <label key={option.value} className="filter-option">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        setResultFilter((current) => {
                          if (option.value === "all") {
                            return ["all"];
                          }
                          const next = current.filter((item) => item !== "all");
                          if (next.includes(option.value)) {
                            const removed = next.filter(
                              (item) => item !== option.value,
                            );
                            return removed.length ? removed : ["all"];
                          }
                          return [...next, option.value];
                        });
                      }}
                    />
                    <span>{option.label}</span>
                  </label>
                );
              })}
            </div>
            <button
              type="button"
              className="status-help-button"
              aria-label="Help with status meanings"
              aria-expanded={showStatusHelp}
              onClick={() => setShowStatusHelp((current) => !current)}
            >
              ?
            </button>
          </div>
          {showStatusHelp ? (
            <div
              className="status-help-popover"
              role="dialog"
              aria-live="polite"
            >
              <ul>
                <li>
                  <strong>Retracted</strong> — the paper is currently listed as
                  retracted in Retraction Watch.
                </li>
                <li>
                  <strong>Verified</strong> — the DOI matches the citation and no
                  retraction notice was found in Retraction Watch. If the paper
                  only had a correction, or was retracted and later reinstated,
                  this is explained in its details.
                </li>
                <li>
                  <strong>Expression of concern</strong> — the paper is not
                  retracted, but the journal has questioned its reliability.
                  Read the notice before relying on it.
                </li>
                <li>
                  <strong>Missing DOI</strong> — the citation did not include a
                  DOI, so it could not be checked automatically.
                </li>
                <li>
                  <strong>Couldn’t be checked automatically</strong> — includes
                  references with no DOI and references whose DOI match or
                  retraction status could not be confirmed.
                </li>
                <li>
                  <strong>No retraction notice found</strong> — no active
                  retraction warning was found, but this should still be checked
                  manually if the citation or DOI looks uncertain.
                </li>
              </ul>
            </div>
          ) : null}
          {resultFilter.includes("all") && !yearFilter ? null : (
            <div className="active-filter-row" aria-label="Active filters">
              {yearFilter && (
                <button
                  type="button"
                  className="filter-chip year-chip"
                  onClick={() => setYearFilter(null)}
                  aria-label={`Remove year ${yearFilter.label} filter`}
                >
                  Year: {yearFilter.label}
                  <span aria-hidden="true">×</span>
                </button>
              )}
              {resultFilter.filter((filter) => filter !== "all").map((filter) => {
                const labelByFilter: Record<ResultsFilter, string> = {
                  all: "All references",
                  retracted: "Retracted",
                  concern: "Expression of concern",
                  verified: "Verified",
                  unchecked: "Couldn’t be checked automatically",
                  missing_doi: "Missing DOI",
                  not_verified: "No retraction notice found",
                };
                const label = labelByFilter[filter];
                return (
                  <button
                    key={filter}
                    type="button"
                    className="filter-chip"
                    onClick={() => {
                      setResultFilter((current) => {
                        const next = current.filter((item) => item !== filter);
                        return next.length ? next : ["all"];
                      });
                    }}
                    aria-label={`Remove ${label} filter`}
                  >
                    {label}
                    <span aria-hidden="true">×</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="reference-search-wrap">
          <input
            type="search"
            className="reference-search"
            value={referenceQuery}
            onChange={(event) => setReferenceQuery(event.target.value)}
            placeholder="Search by citation, title, DOI, PMID, author"
            aria-label="Search references"
          />
          <div className="sort-menu-wrap">
            <button
              type="button"
              className="sort-button"
              aria-label="Sort references"
              aria-expanded={sortMenuOpen}
              aria-haspopup="menu"
              title="Sort references"
              onClick={() => setSortMenuOpen((open) => !open)}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M6 3v13m0 0-3-3m3 3 3-3M14 17V4m0 0-3 3m3-3 3 3" />
              </svg>
            </button>
            {sortMenuOpen && (
              <div className="sort-menu" role="menu" aria-label="Sort references">
                {sortOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={sortMode === option.value}
                    className={sortMode === option.value ? "sort-option selected" : "sort-option"}
                    onClick={() => {
                      setSortMode(option.value);
                      setSortMenuOpen(false);
                    }}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="finding-list">
          {matchingFindings.map((item) => {
            const isExpanded = expandedReferenceIds.includes(item.reference_id);
            const detailsId = `reference-details-${item.reference_id}`;
            return (
              <article
                className={`finding-card ${isExpanded ? "finding-expanded" : ""}`}
                key={item.reference_id}
              >
                <div className="finding-compact-row">
                  <div className="finding-main">
                    <h3>{item.title || "Untitled reference"}</h3>
                    {item.year && <span className="finding-year">{item.year}</span>}
                  </div>
                  <div className="finding-actions">
                    <span className={`result-badge ${verificationClass(item.verification_status, item.verification_note)}`}>
                      {verificationLabel(item.verification_status, item.verification_note)}
                    </span>
                    {(item.title || item.authors || item.year || item.doi) && (
                      <button
                        type="button"
                        className="copy-search-button"
                        aria-label={copiedReferenceId === item.reference_id ? "Citation copied" : "Copy citation"}
                        title={copiedReferenceId === item.reference_id ? "Citation copied" : "Copy citation"}
                        onClick={() => void copyReferenceSearchText(item)}
                      >
                        {copiedReferenceId === item.reference_id ? (
                          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4 10 4 4 8-8" /></svg>
                        ) : (
                          <svg viewBox="0 0 20 20" aria-hidden="true">
                            <rect x="7" y="6" width="9" height="11" rx="1.5" />
                            <path d="M13 6V4.5A1.5 1.5 0 0 0 11.5 3h-7A1.5 1.5 0 0 0 3 4.5v9A1.5 1.5 0 0 0 4.5 15H7" />
                          </svg>
                        )}
                      </button>
                    )}
                    {item.pmid && (
                      <a
                        className="pubmed-link"
                        href={`https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(item.pmid.trim())}/`}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open PMID ${item.pmid} in PubMed`}
                        title="Open in PubMed"
                      >
                        <svg viewBox="0 0 20 20" aria-hidden="true">
                          <path d="M11 4h5v5m-.5-4.5L9 11" />
                          <path d="M15 11v4.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 3 15.5v-9A1.5 1.5 0 0 1 4.5 5H9" />
                        </svg>
                      </a>
                    )}
                    <button
                      type="button"
                      className={`expand-reference-button ${isExpanded ? "expanded" : ""}`}
                      aria-label={isExpanded ? "Hide reference details" : "Show reference details"}
                      aria-expanded={isExpanded}
                      aria-controls={detailsId}
                      onClick={() => setExpandedReferenceIds((current) =>
                        current.includes(item.reference_id)
                          ? current.filter((referenceId) => referenceId !== item.reference_id)
                          : [...current, item.reference_id],
                      )}
                    >
                      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 7.5 5 5 5-5" /></svg>
                    </button>
                  </div>
                </div>
                {isExpanded && (
                  <div className="finding-details" id={detailsId}>
                    <p className="finding-authors">{item.authors || "Authors unavailable"}</p>
                    {item.doi && <p className="metadata"><b>DOI</b> {item.doi}</p>}
                    {(item.verification_note || verificationInfo(item.verification_status)) && (
                      <p className="verification-note">
                        {item.verification_note || verificationInfo(item.verification_status)}
                      </p>
                    )}
                    {item.retracted_publication && (
                      <div className="retraction-info">
                        <strong>Retraction notice</strong>
                        {item.retracted_publication.title && <p>{item.retracted_publication.title}</p>}
                        {item.retracted_publication.retraction_reason && (
                          <p>Reason: {item.retracted_publication.retraction_reason}</p>
                        )}
                        <small>{item.retracted_publication.source || item.detection_method}</small>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
          {matchingFindings.length === 0 && (
            <p className="empty-state">
              {referenceQuery
                ? "No references match your search."
                : "No references match this filter."}
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
