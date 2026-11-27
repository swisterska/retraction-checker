import { useState } from "react";
import type { FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { request } from "../../shared/api";
import { Brand } from "../../components/Brand";

export type AuthPageProps = {
  error: string;
  onSubmit: (
    email: string,
    password: string,
  ) => Promise<boolean | "email_unverified">;
};

export function AuthPage({
  mode,
  error,
  onSubmit,
}: AuthPageProps & { mode: "login" | "register" }) {
  const [email, setEmail] = useState(
    () => new URLSearchParams(window.location.search).get("email") || "",
  );
  const [password, setPassword] = useState("");
  const [localError, setLocalError] = useState("");
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState("");
  const [needsVerification, setNeedsVerification] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const registered = Boolean(
    (location.state as { registered?: boolean } | null)?.registered,
  );
  const registering = mode === "register";
  async function submit(event: FormEvent) {
    event.preventDefault();
    setLocalError("");
    setBusy(true);
    const result = await onSubmit(email, password);
    setBusy(false);
    if (result === true && registering)
      navigate("/login", { state: { registered: true } });
    else if (result === true) navigate("/");
    else if (result === "email_unverified") setNeedsVerification(true);
    else setLocalError("Check the details and try again.");
  }
  async function resendVerification() {
    setResending(true);
    setResendMessage("");
    try {
      const csrf = await request<{ csrf_token: string }>("/csrf");
      const result = await request<{ message: string }>(
        "/resend-verification",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": csrf.csrf_token,
          },
          body: JSON.stringify({ email }),
        },
      );
      setResendMessage(result.message);
    } catch (cause) {
      setResendMessage(
        cause instanceof Error ? cause.message : "Could not resend the link.",
      );
    } finally {
      setResending(false);
    }
  }
  return (
    <main className="auth-shell">
      <section className="auth-card">
        <Brand />
        <p className="eyebrow">RESEARCH INTEGRITY, MADE CLEAR</p>
        <h1>{registering ? "Create your account" : "Welcome back"}</h1>
        <p className="muted">
          {registering
            ? "Start checking your references for retraction notices."
            : "Sign in to review your document checks."}
        </p>
        <form onSubmit={submit} className="form-stack">
          <label>
            Email address
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            Password
            <input
              type="password"
              autoComplete={registering ? "new-password" : "current-password"}
              minLength={8}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {registered && (
            <p className="success" role="status">
              Account saved. Check your email and click the confirmation link
              before signing in.
            </p>
          )}
          {(error || localError) && (
            <p className="alert" role="alert">
              {error || localError}
            </p>
          )}
          <button className="primary" disabled={busy}>
            {busy ? "Please wait…" : registering ? "Create account" : "Sign in"}
          </button>
          {needsVerification && (
            <div>
              <button
                className="quiet-button"
                type="button"
                disabled={resending || !email}
                onClick={() => void resendVerification()}
              >
                {resending ? "Sending…" : "Resend confirmation link"}
              </button>
              {resendMessage && (
                <p className="success" role="status">
                  {resendMessage}
                </p>
              )}
            </div>
          )}
        </form>
        <p className="auth-switch">
          {registering
            ? "Already have an account?"
            : "New to Retraction Checker?"}{" "}
          <Link to={registering ? "/login" : "/register"}>
            {registering ? "Sign in" : "Create an account"}
          </Link>
        </p>
      </section>
      <aside className="auth-aside">
        <div className="orb orb-one" />
        <div className="orb orb-two" />
        <p className="eyebrow">TRUST EVERY CITATION</p>
        <h2>Make confident decisions about the research you rely on.</h2>
        <p>
          Upload a paper and quickly see whether its references have been
          retracted.
        </p>
        <div className="aside-note">
          <span>✓</span> Your documents stay private to your account
        </div>
      </aside>
    </main>
  );
}
