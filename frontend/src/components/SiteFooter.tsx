import { Link } from "react-router-dom";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div>
          <p className="site-footer-title">Retraction Checker</p>
          <p>Engineering thesis project · © 2026 Julia Świsterska</p>
          <p><a href="mailto:278448@student.pwr.edu.pl">278448@student.pwr.edu.pl</a></p>
        </div>
        <nav className="site-footer-links" aria-label="Footer navigation">
          <Link to="/about">About</Link>
          <a
            href="https://www.crossref.org/documentation/retrieve-metadata/retraction-watch/"
            target="_blank"
            rel="noreferrer"
          >
            Data source
          </a>
        </nav>
      </div>
      <p className="site-footer-credit">
        Retraction Watch data is provided through Crossref. This independent
        student project is not affiliated with or endorsed by Retraction Watch
        or Crossref.
      </p>
    </footer>
  );
}
