import { Link } from "react-router-dom";
import { Brand } from "../../components/Brand";
import { SiteFooter } from "../../components/SiteFooter";

export function AboutPage() {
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

        <section className="about-section">
          <h2>How it works</h2>
          <ul>
            <li>The interface is built with React and TypeScript.</li>
            <li>The backend uses Python and Flask to handle accounts, PDFs, and reports.</li>
            <li>GROBID extracts reference information from uploaded PDFs.</li>
            <li>DOI and PubMed identifiers help match references to publications.</li>
            <li>The analysis compares references with a local Retraction Watch dataset.</li>
          </ul>
        </section>

        <section className="about-section about-source">
          <h2>Data source and attribution</h2>
          <p>
            Retraction Watch is the main source of retraction records used by
            this project. Crossref makes the Retraction Watch dataset publicly
            available as a CSV file, and Retraction Watch updates that dataset
            on working days. During analysis, this application tries to refresh
            its local copy when it is more than 24 hours old.
          </p>
          <p>
            The data is curated by Retraction Watch and distributed through
            Crossref. Please refer to the source documentation for the latest
            access and attribution guidance. If you use these records in
            published research, Crossref asks users to cite the source.
          </p>
          <p className="about-source-links">
            <a
              href="https://www.crossref.org/documentation/retrieve-metadata/retraction-watch/"
              target="_blank"
              rel="noreferrer"
            >
              Crossref: Retraction Watch data and access details
            </a>
            <a
              href="https://gitlab.com/crossref/retraction-watch-data"
              target="_blank"
              rel="noreferrer"
            >
              Crossref Retraction Watch dataset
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
