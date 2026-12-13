# Retraction Checker

Retraction Checker is a web application that detects retracted publications among the references of a scientific article. It was developed as part of the engineering thesis *Retracted Papers in Meta-Analyses and Systematic Reviews* (Wrocław University of Science and Technology).

The user uploads an article as a PDF file. The application:

1. extracts the title and the references of the article with [GROBID](https://github.com/kermitt2/grobid),
2. adds PubMed identifiers and confirms each DOI against its metadata from doi.org,
3. compares the confirmed DOIs with the Retraction Watch dataset,
4. shows a report in which every reference has one of the statuses: **Retracted**, **Expression of concern**, **Verified**, **Not confirmed**, or **Missing DOI**.

Registered users can save their documents and add them to a watch list. Saved documents are checked again every day, and the user is notified by e-mail when a cited publication is retracted after the analysis. Researchers can also import their list of publications from Google Scholar (CSV export) and check the references of their own articles. Guests can analyse one document per e-mail address every 24 hours and receive the report as a PDF file.

## Technologies

- **Backend:** Python 3.14, Flask, SQLAlchemy (SQLite), Biopython, pandas, lxml, pypdf
- **Frontend:** React, TypeScript, React Router, Vite, served by nginx
- **Services:** GROBID 0.9.1, MailHog (test mail server)
- **Tests:** pytest (backend), Node.js test runner (frontend)

All parts of the application run in Docker containers.

## Requirements

- [Git](https://git-scm.com/)
- [Docker](https://www.docker.com/) with Docker Compose (e.g., Docker Desktop)
- an internet connection (PubMed, doi.org, and the Retraction Watch dataset are used during the analysis)

## Installation

Clone the repository and create the configuration file from the example:

```bash
git clone https://github.com/swisterska/retraction-checker.git
cd retraction-checker
cp .env.example .env
```

Fill in two values in `.env`:

- `SECRET_KEY` – a long random string used to sign the session cookies,
- `NCBI_EMAIL` – a contact e-mail address that is sent with the requests to PubMed and doi.org.

## Running the application

Build and start all containers with one command:

```bash
docker compose up --build
```

At the first start, Docker downloads and builds the images, which takes several minutes. Then open:

| Address | What it is |
|---|---|
| http://localhost:5173 | Retraction Checker |
| http://localhost:8025 | MailHog – e-mails sent by the application (e.g., account confirmation links, guest reports) |

The application consists of four containers:

- **backend** – Flask REST API with the background worker that runs the analyses,
- **frontend** – nginx serving the built React application and forwarding `/api` requests to the backend,
- **grobid** – extraction of the title and references from PDF files,
- **mailhog** – local test mail server.

The database is stored in the `instance/` folder of the project. The Retraction Watch dataset is downloaded at the first analysis, kept in a Docker volume, and updated automatically.

Stop the application with `Ctrl+C` or:

```bash
docker compose down
```

## Configuration

The application is configured with environment variables in `.env`:

| Variable | Value in Docker | Purpose |
|---|---|---|
| `SECRET_KEY` | – (required) | Key used to sign the session cookies |
| `PORT` | `5003` | Port of the backend |
| `APP_PUBLIC_URL` | `http://localhost:5173` | Address of the frontend, used in the links sent by e-mail |
| `NCBI_EMAIL` | – | Contact address sent to PubMed and doi.org |
| `NCBI_API_KEY` | – (optional) | NCBI API key, which allows more requests to PubMed per second |
| `SMTP_HOST`, `SMTP_PORT` | `mailhog`, `1025` | Address of the mail server |
| `SMTP_USERNAME`, `SMTP_PASSWORD` | – | Account on a real mail server |
| `MAIL_FROM` | `retraction-checker@localhost` | Sender of the e-mails |
| `GROBID_URL` | `http://grobid:8070/api/processReferences` | Address of GROBID |
| `RETRACTIONS_CSV_PATH` | `/app/data/retractions.csv` | Location of the Retraction Watch dataset |
| `HOST` | `0.0.0.0` | Address on which the backend listens |
| `GROBID_TIMEOUT` | `300` | Time limit of a GROBID request, in seconds |
| `MAX_CONCURRENT_DOI_LOOKUPS` | `2` | Number of parallel requests to doi.org |

`GROBID_URL`, `RETRACTIONS_CSV_PATH`, and `HOST` are already set in `docker-compose.yml`.

## Tests

Backend tests (pytest, in the backend container):

```bash
docker compose run --rm backend python -m pytest app/tests
```

Frontend tests (Node.js test runner, in a Node.js container; `-v /frontend/node_modules` keeps the packages installed on the host unchanged):

```bash
docker run --rm -v "$PWD/frontend":/frontend \
  -v /frontend/node_modules -w /frontend \
  node:22-slim sh -c "npm ci && npm test"
```

## Project structure

```
app/                  Flask backend
  route_modules/      REST API endpoints (authentication, documents, Google Scholar import)
  services/           GROBID, PubMed, doi.org, Retraction Watch, monitoring, e-mails, PDF reports
  tests/              backend tests
  analysis_worker.py  background worker that runs the analyses
  main.py             application entry point
frontend/             React + TypeScript frontend
  src/                pages, components, and shared helpers
  tests/              frontend tests
docker-compose.yml    all services of the application
Dockerfile            backend image
```

## Data sources

- Retraction data: [Retraction Watch Database](https://gitlab.com/crossref/retraction-watch-data), provided through Crossref. This independent student project is not affiliated with or endorsed by Retraction Watch or Crossref.
- Identifiers and metadata: [PubMed](https://pubmed.ncbi.nlm.nih.gov) (NCBI E-utilities) and [doi.org](https://www.doi.org).
