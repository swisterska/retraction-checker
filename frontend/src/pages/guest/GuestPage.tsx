import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ApiRequestError, request } from "../../shared/api";
import { Brand } from "../../components/Brand";

export function GuestPage() {
  const [csrfToken, setCsrfToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [rateLimited, setRateLimited] = useState(false);
  const [email, setEmail] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [accountExists, setAccountExists] = useState(false);

  useEffect(() => {
    let active = true;
    request<{ csrf_token: string }>("/csrf")
      .then((result) => {
        if (active) setCsrfToken(result.csrf_token);
      })
      .catch((cause) => {
        if (active)
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not start a guest session.",
          );
      });
    return () => {
      active = false;
    };
  }, []);

  async function analyze(file?: File, continueAsGuest = false) {
    if (!file || !csrfToken) return;
    setError("");
    setSuccess("");
    setRateLimited(false);
    setBusy(true);
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("email", email);
      if (continueAsGuest) body.append("continue_as_guest", "true");
      const result = await request<{ report_id: string; message?: string }>(
        "/guest/jobs",
        {
          method: "POST",
          headers: { "X-CSRF-Token": csrfToken },
          body,
        },
      );
      setAccountExists(false);
      setSelectedFile(null);
      setSuccess(result.message || "We’ll email you when the report is ready.");
    } catch (cause) {
      if (cause instanceof ApiRequestError && cause.code === "ACCOUNT_EXISTS") {
        setSelectedFile(file);
        setAccountExists(true);
      }
      if (
        cause instanceof ApiRequestError &&
        ["GUEST_RATE_LIMIT", "GUEST_ANALYSIS_IN_PROGRESS"].includes(
          cause.code || "",
        )
      ) {
        setRateLimited(true);
      }
      setError(cause instanceof Error ? cause.message : "Analysis failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <Brand />
        <Link className="quiet-button" to="/login">
          Sign in
        </Link>
      </header>
      <main className="guest-main">
        <Link className="back-link" to="/">
          ← Back
        </Link>
        <p className="eyebrow">GUEST CHECK</p>
        <h1>Try one reference check</h1>
        <p className="muted guest-intro">
          Enter your email and upload a PDF. We’ll email the report as a PDF
          attachment. Guest checks are limited to one per email every 24 hours.
        </p>
        <section className="guest-upload-card">
          <span className="upload-icon">↑</span>
          <h2>
            {busy ? "Checking your references…" : "Choose a research paper"}
          </h2>
          <p>PDF only · Maximum file size 16 MB</p>
          <label className="guest-email-field">
            Email for the report
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              required
            />
          </label>
          <label
            className={`upload-button ${busy || !csrfToken || !email.trim() ? "disabled" : ""}`}
          >
            {busy ? "Analysis in progress…" : "Choose a PDF"}
            <input
              type="file"
              accept="application/pdf,.pdf"
              disabled={busy || !csrfToken || !email.trim()}
              onChange={(event) => {
                void analyze(event.currentTarget.files?.[0]);
                event.currentTarget.value = "";
              }}
            />
          </label>
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}
          {rateLimited && (
            <div
              className="guest-wait-cta"
              role="group"
              aria-label="Guest check waiting period"
            >
              <p>
                {accountExists
                  ? "Already have an account? Sign in to keep your reports together."
                  : "Don’t want to wait? Register now and save your documents."}
              </p>
              <Link
                className="primary"
                to={
                  accountExists
                    ? `/login?email=${encodeURIComponent(email)}`
                    : `/register${email ? `?email=${encodeURIComponent(email)}` : ""}`
                }
              >
                {accountExists ? "Sign in" : "Register now"}
              </Link>
            </div>
          )}
          {success && (
            <p className="success" role="status">
              {success}
            </p>
          )}
          {accountExists && selectedFile && !rateLimited && (
            <div
              className="guest-account-choice"
              role="group"
              aria-label="Email already has an account"
            >
              <p>
                This email already has an account. Sign in to keep unlimited
                checks together, or continue as a guest.
              </p>
              <Link
                className="quiet-button"
                to={`/login?email=${encodeURIComponent(email)}`}
              >
                Sign in
              </Link>
              <button
                type="button"
                className="secondary-button"
                disabled={busy}
                onClick={() => void analyze(selectedFile, true)}
              >
                Continue as guest
              </button>
            </div>
          )}
        </section>
        {!accountExists && !rateLimited && (
          <p className="guest-limit-note">
            Want unlimited checks and saved reports?{" "}
            <Link
              to={`/register${email ? `?email=${encodeURIComponent(email)}` : ""}`}
            >
              Create an account
            </Link>
          </p>
        )}
      </main>
    </div>
  );
}
