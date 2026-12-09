import { useState } from "react";
import { Link } from "react-router-dom";
import { Brand } from "../../components/Brand";
import { SiteFooter } from "../../components/SiteFooter";

const PIPELINE = [
  { icon: "↑", label: "Upload" },
  { icon: "◷", label: "Queue" },
  { icon: "≣", label: "GROBID" },
  { icon: "＋", label: "PubMed" },
  { icon: "✓", label: "DOI check" },
  { icon: "⚑", label: "Retraction Watch" },
  { icon: "▤", label: "Report" },
  { icon: "↻", label: "Monitoring" },
];

const STEPS: {
  title: string;
  tool?: string;
  text: string;
  details?: string[];
}[] = [
  {
    title: "Upload a PDF",
    text: "Upload a paper on your workspace, try it as a guest, or add the missing papers from your Google Scholar list on the Profile page.",
    details: [
      "Only PDF files up to 16 MB are accepted.",
      "The file must not be password-protected and must contain readable text (not just scanned images).",
      "On the Profile page the app also checks that the PDF really is the paper you picked from the list.",
    ],
  },
  {
    title: "Wait in the queue",
    tool: "Background worker",
    text: "The file is saved as an analysis job. A separate worker process picks up jobs one by one, so the analysis continues even if you close the browser.",
  },
  {
    title: "Extract the references",
    tool: "GROBID",
    text: "GROBID reads the reference list of the PDF and turns each citation into structured data: title, authors, year and DOI when the citation includes one.",
  },
  {
    title: "Add PubMed identifiers",
    tool: "PubMed",
    text: "Each reference is looked up in PubMed, first by its DOI and then by its exact title, to add a PubMed ID (PMID) where one exists.",
  },
  {
    title: "Confirm each DOI",
    tool: "doi.org",
    text: "The DOI is resolved and its official metadata is compared with the citation. The title, and the first author when available, must match.",
    details: [
      "This prevents a typo in a DOI from marking the wrong paper as retracted.",
    ],
  },
  {
    title: "Check for retractions",
    tool: "Retraction Watch",
    text: "Confirmed DOIs are compared with a local copy of the Retraction Watch dataset. The copy is refreshed when it is more than 24 hours old.",
  },
  {
    title: "Read the report",
    text: "The results are saved to your account and you receive an email when the report is ready. The report lists every reference with its status and, for retracted papers, the reason given in the notice.",
  },
  {
    title: "Keep watching",
    tool: "Watch list",
    text: "Add a document to your watch list with the ★ button. Its references are checked again every day, and you are notified if one of them is retracted later.",
  },
];

const STATUSES = [
  {
    label: "Retracted",
    icon: "⚑",
    tone: "warning",
    badge: "warning",
    text: "The DOI was confirmed to match the citation and the paper is currently listed as retracted in Retraction Watch. Corrections and expressions of concern are not counted as retractions.",
    action: "Open the retraction notice and decide whether to keep, replace or comment on this citation.",
  },
  {
    label: "No retraction notice found",
    icon: "?",
    tone: "unknown",
    badge: "clear",
    text: "The reference is not flagged, but the DOI could not be confirmed against the citation, or the retraction data was not up to date.",
    action: "Check the citation details and the DOI by hand if anything looks off.",
  },
  {
    label: "Missing DOI",
    icon: "∅",
    tone: "missing",
    badge: "missing",
    text: "The citation has no DOI, so it could not be checked automatically.",
    action: "Find the DOI of the paper and check it yourself.",
  },
  {
    label: "Verified",
    icon: "✓",
    tone: "clear",
    badge: "clear",
    text: "The DOI matches the citation and no retraction notice was found in the current Retraction Watch data. A correction or a later reinstatement is mentioned in the reference details.",
    action: "Nothing to do.",
  },
  {
    label: "Expression of concern",
    icon: "!",
    tone: "missing",
    badge: "missing",
    text: "The paper is not retracted, but Retraction Watch lists an expression of concern: the journal has questioned its reliability.",
    action: "Read the notice and decide whether the citation can stay.",
  },
];

const TECH = [
  {
    icon: "⌘",
    name: "React + TypeScript",
    role: "The interface you use to upload papers and read the reports.",
  },
  {
    icon: "⚙",
    name: "Python + Flask",
    role: "The backend that handles accounts, PDFs, the analysis queue and reports.",
  },
  {
    icon: "≣",
    name: "GROBID",
    role: "Extracts the reference list from each uploaded PDF.",
  },
  {
    icon: "＋",
    name: "PubMed & doi.org",
    role: "Add PubMed IDs and confirm that each DOI matches its citation.",
  },
  {
    icon: "⚑",
    name: "Retraction Watch",
    role: "A local copy of the dataset, refreshed daily, is the source of retraction records.",
  },
  {
    icon: "✉",
    name: "Email & watch list",
    role: "You get an email when a report is ready or when a watched reference is retracted.",
  },
];

export function AboutPage() {
  const [activeStatus, setActiveStatus] = useState<string | null>(null);
  const current = STATUSES.find((status) => status.label === activeStatus);

  return (
    <div className="app-shell about-shell">
      <header className="topbar">
        <Brand />
        <Link className="quiet-button" to="/">
          Home
        </Link>
      </header>
      <main className="about-main">
        <Link className="back-link" to="/">
          ← Back to Retraction Checker
        </Link>
        <p className="eyebrow">ABOUT THE PROJECT</p>
        <h1>Retraction Checker</h1>
        <p className="about-lede">
          A web application that helps researchers review whether references in
          a PDF are listed as retracted in the Retraction Watch data.
        </p>

        <section className="about-section">
          <h2>What the application does</h2>
          <p>
            Upload a research paper and the application extracts its references,
            checks available publication identifiers, and compares them with
            retraction records. The report shows the references found and the
            status returned by the check so that you can review the source
            details.
          </p>
          <p>
            A result is an aid to reviewing a citation. It does not judge the
            quality of a paper or replace checking the linked publication and
            notice.
          </p>
        </section>

        <section className="about-section about-how">
          <h2>How it works</h2>
          <div className="how-grid">
            {TECH.map((item) => (
              <div className="how-card" key={item.name}>
                <span className="how-icon" aria-hidden="true">
                  {item.icon}
                </span>
                <strong>{item.name}</strong>
                <p>{item.role}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="about-section about-workflow">
          <p className="eyebrow">WORKFLOW</p>
          <h2>What happens after you upload a paper</h2>
          <p>
            Every PDF goes through the same steps. The analysis runs in the
            background, so you can close the page and come back when the report
            is ready.
          </p>

          <ol className="pipeline" aria-label="Analysis steps at a glance">
            {PIPELINE.map((step, index) => (
              <li key={step.label} style={{ animationDelay: `${index * 70}ms` }}>
                <span className="pipeline-icon" aria-hidden="true">
                  {step.icon}
                </span>
                <span className="pipeline-label">{step.label}</span>
              </li>
            ))}
          </ol>

          <ol className="workflow-steps">
            {STEPS.map((step, index) => (
              <li key={step.title}>
                <span className="workflow-number" aria-hidden="true">
                  {index + 1}
                </span>
                <div className="workflow-card">
                  <div className="workflow-card-head">
                    <h3>
                      <span className="workflow-icon" aria-hidden="true">
                        {PIPELINE[index]?.icon}
                      </span>
                      {step.title}
                    </h3>
                    {step.tool && <span className="workflow-tool">{step.tool}</span>}
                  </div>
                  <p>{step.text}</p>
                  {step.details && (
                    <ul>
                      {step.details.map((detail) => (
                        <li key={detail}>{detail}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="about-section about-statuses">
          <p className="eyebrow">READING THE REPORT</p>
          <h2>What the report shows</h2>
          <p>
            Each reference gets one of five statuses. Hover over a status to
            see what it means and what to do.
          </p>
          <div className="status-row" role="list">
            {STATUSES.map((status) => (
              <button
                type="button"
                role="listitem"
                key={status.label}
                className={`status-tile ${status.tone} ${activeStatus === status.label ? "active" : ""}`}
                aria-describedby="status-detail"
                onMouseEnter={() => setActiveStatus(status.label)}
                onFocus={() => setActiveStatus(status.label)}
                onClick={() => setActiveStatus(status.label)}
              >
                <span className="status-tile-icon" aria-hidden="true">
                  {status.icon}
                </span>
                <span className="status-tile-label">{status.label}</span>
              </button>
            ))}
          </div>
          <div
            id="status-detail"
            className={`status-detail ${current ? current.tone : ""}`}
            aria-live="polite"
          >
            {current ? (
              <>
                <span className={`result-badge ${current.badge}`}>
                  {current.label}
                </span>
                <p>{current.text}</p>
                <small>{current.action}</small>
              </>
            ) : (
              <p className="status-detail-hint">
                Point at one of the statuses above.
              </p>
            )}
          </div>
          <p className="about-note">
            A status is an aid to reviewing a citation. It does not judge the
            quality of a paper, so always open the linked publication and the
            retraction notice before drawing conclusions.
          </p>
        </section>

        <section className="about-section about-source">
          <h2>Where does the data come from?</h2>
          <p>
            Retraction records come from{" "}
            <strong>Retraction Watch</strong>, shared publicly by Crossref and
            updated on working days. The app refreshes its copy when it is more
            than 24 hours old.
          </p>
          <details className="about-more">
            <summary>
              <span className="about-more-icon" aria-hidden="true">
                ?
              </span>
              Using this data in your own research?
            </summary>
            <p>
              The data is curated by Retraction Watch and distributed by
              Crossref. If you use these records in published work, cite the
              source and check Crossref’s documentation for current attribution
              guidance.
            </p>
          </details>
          <p className="about-source-links">
            <a
              href="https://www.crossref.org/documentation/retrieve-metadata/retraction-watch/"
              target="_blank"
              rel="noreferrer"
            >
              Crossref documentation
            </a>
            <a
              href="https://gitlab.com/crossref/retraction-watch-data"
              target="_blank"
              rel="noreferrer"
            >
              Dataset
            </a>
            <a
              href="https://retractionwatch.com/"
              target="_blank"
              rel="noreferrer"
            >
              Retraction Watch
            </a>
          </p>
        </section>

        <section className="about-section about-contact">
          <h2>Project information</h2>
          <dl>
            <div>
              <dt>Author</dt>
              <dd>Julia Świsterska</dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>
                <a href="mailto:278448@student.pwr.edu.pl">
                  278448@student.pwr.edu.pl
                </a>
              </dd>
            </div>
            <div>
              <dt>Project type</dt>
              <dd>Engineering thesis project</dd>
            </div>
          </dl>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
