import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { request } from "../../shared/api";
import { Brand } from "../../components/Brand";
import { SiteFooter } from "../../components/SiteFooter";
import { UsageChart } from "../../components/UsageChart";
import type { UsageTimeline } from "../../components/UsageChart";
import retractionCheckerImage from "../../assets/retraction-checker.png";

const REPORT_ITEMS = [
  {
    icon: "≣",
    label: "References",
    text: "Every reference found in the PDF, with its title, authors, year and DOI.",
  },
  {
    icon: "⚑",
    label: "Retractions",
    text: "References listed as retracted in Retraction Watch, with the reason given in the notice.",
  },
  {
    icon: "?",
    label: "To review",
    text: "References without a DOI, or whose DOI could not be confirmed against the citation.",
  },
  {
    icon: "✓",
    label: "Verified",
    text: "References whose DOI matches the citation and that have no retraction notice.",
  },
];

export function LandingPage() {
  const [activeItem, setActiveItem] = useState<number | null>(null);
  const [papersAnalyzed, setPapersAnalyzed] = useState<number | null>(null);
  const [statsUnavailable, setStatsUnavailable] = useState(false);
  const [timeline, setTimeline] = useState<UsageTimeline | null>(null);
  const [whyOpen, setWhyOpen] = useState(false);

  useEffect(() => {
    let active = true;
    request<{ papers_analyzed: number; timeline?: UsageTimeline }>("/stats")
      .then((result) => {
        if (active && Number.isFinite(result.papers_analyzed)) {
          setPapersAnalyzed(result.papers_analyzed);
        }
        if (active && result.timeline?.points) {
          setTimeline(result.timeline);
        }
      })
      .catch(() => {
        if (active) setStatsUnavailable(true);
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="app-shell landing-shell">
      <header className="topbar">
        <Brand />
        <nav className="site-nav" aria-label="Main navigation">
          <Link className="quiet-button" to="/about">
            About
          </Link>
          <Link className="quiet-button" to="/login">
            Sign in
          </Link>
        </nav>
      </header>
      <main className="landing-main">
        <section className="landing-hero">
          <div className="landing-copy">
            <p className="eyebrow">RETRACTION CHECKER</p>
            <h1>Check references in your research.</h1>
            <p className="landing-lede">
              Upload a PDF to see which references may have a retraction notice.
              Review the details before deciding what they mean for your work.
            </p>
            <div className="landing-actions">
              <Link className="primary landing-primary" to="/try">
                Try without an account <span aria-hidden="true">→</span>
              </Link>
              <Link className="secondary-action" to="/login">
                Sign in to your account
              </Link>
            </div>
            <p className="landing-footnote">
              Guest reports are temporary. Sign in to keep reports in your
              history.
            </p>
          </div>
          <div className="landing-side">
            <img
              className="landing-art"
              src={retractionCheckerImage}
              alt="A research paper and references being checked with a magnifying glass"
            />
          </div>
        </section>
        <section className="landing-steps landing-report">
          <h2>What the report shows</h2>
          <div className="landing-report-tiles" role="list">
            {REPORT_ITEMS.map((item, index) => (
              <button
                type="button"
                role="listitem"
                key={item.label}
                className={`landing-report-tile ${activeItem === index ? "active" : ""}`}
                aria-describedby="landing-report-detail"
                onMouseEnter={() => setActiveItem(index)}
                onFocus={() => setActiveItem(index)}
                onClick={() => setActiveItem(index)}
              >
                <span className="landing-report-icon" aria-hidden="true">
                  {item.icon}
                </span>
                <span className="landing-report-label">{item.label}</span>
              </button>
            ))}
          </div>
          <p
            id="landing-report-detail"
            className={`landing-report-detail ${activeItem === null ? "" : "visible"}`}
            aria-live="polite"
          >
            {activeItem === null
              ? "Hover over an icon to see what you will find in the report."
              : REPORT_ITEMS[activeItem].text}
          </p>
          <p>
            Results should be checked against the linked publication details.
          </p>
        </section>
        <section className="landing-impact">
          <div className="landing-usage">
            <div className="landing-usage-head">
              <div className="landing-paper-counter" aria-live="polite">
                <span className="landing-counter-text">
                  <strong>
                    {papersAnalyzed === null
                      ? "—"
                      : papersAnalyzed.toLocaleString()}
                  </strong>
                  <span>
                    {papersAnalyzed === null
                      ? statsUnavailable
                        ? "count unavailable"
                        : "loading count…"
                      : papersAnalyzed === 1
                        ? "paper analyzed"
                        : "papers analyzed"}
                  </span>
                </span>
              </div>
              <div
                className={`landing-why ${whyOpen ? "open" : ""}`}
                onMouseEnter={() => setWhyOpen(true)}
                onMouseLeave={() => setWhyOpen(false)}
              >
                <button
                  type="button"
                  className="landing-why-button"
                  aria-expanded={whyOpen}
                  aria-controls="landing-why-text"
                  onClick={() => setWhyOpen((current) => !current)}
                  onBlur={() => setWhyOpen(false)}
                >
                  <span aria-hidden="true">i</span>
                  Why it matters
                </button>
                <p id="landing-why-text" className="landing-why-text" role="note">
                  By making later changes to cited studies visible, the tool
                  helps researchers keep evidence reviews transparent and
                  reproducible.
                </p>
              </div>
            </div>
            {timeline && <UsageChart timeline={timeline} />}
          </div>
        </section>
        <section className="landing-note" aria-labelledby="landing-note-title">
          <div className="landing-note-flow" aria-hidden="true">
            <span className="landing-note-doc">PDF</span>
            <span className="landing-note-arrow" />
            <span className="landing-note-lens">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                <circle cx="10.5" cy="10.5" r="6" />
                <path d="M15 15l5 5" />
              </svg>
            </span>
            <span className="landing-note-arrow" />
            <span className="landing-note-doc same">
              PDF
              <i>✓</i>
            </span>
          </div>
          <div className="landing-note-copy">
            <h2 id="landing-note-title">Just a checking tool</h2>
            <ul>
              <li>
                <span aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="5" y="11" width="14" height="9" rx="2" />
                    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
                  </svg>
                </span>
                <strong>Nothing is changed.</strong> Your PDF and its
                references stay exactly as they are; the tool only reads them.
              </li>
              <li>
                <span aria-hidden="true">⚑</span>
                <strong>It points, it doesn't judge.</strong> It shows possible
                retraction notices, not the quality or reliability of a paper.
              </li>
              <li>
                <span aria-hidden="true">✓</span>
                <strong>You decide.</strong> Review each flagged source before
                changing anything in your work.
              </li>
            </ul>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
