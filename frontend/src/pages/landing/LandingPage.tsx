import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { request } from "../../shared/api";
import { Brand } from "../../components/Brand";
import { SiteFooter } from "../../components/SiteFooter";
import retractionCheckerImage from "../../assets/retraction-checker.png";

export function LandingPage() {
  const [papersAnalyzed, setPapersAnalyzed] = useState<number | null>(null);
  const [statsUnavailable, setStatsUnavailable] = useState(false);

  useEffect(() => {
    let active = true;
    request<{ papers_analyzed: number }>("/stats")
      .then((result) => {
        if (active && Number.isFinite(result.papers_analyzed)) {
          setPapersAnalyzed(result.papers_analyzed);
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
            <div className="landing-steps">
              <h2>What the report shows</h2>
              <ul>
                <li>References extracted from the PDF</li>
                <li>Matches found in the retraction data</li>
                <li>References that could not be confirmed</li>
              </ul>
              <p>
                Results should be checked against the linked publication details.
              </p>
            </div>
          </div>
        </section>
        <section className="landing-impact">
          <div className="landing-impact-copy">
            <p className="eyebrow">WHY IT MATTERS</p>
            <p className="landing-purpose">
              By making later changes to cited studies visible, the tool helps
              researchers keep evidence reviews transparent and reproducible.
            </p>
          </div>
          <div className="landing-paper-counter" aria-live="polite">
            <strong>
              {papersAnalyzed === null ? "—" : papersAnalyzed.toLocaleString()}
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
          </div>
        </section>
        <p className="landing-note">
          This tool helps identify possible retraction notices; it does not
          assess the quality or reliability of a paper.
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
