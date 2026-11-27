import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { request } from "../../shared/api";
import { Brand } from "../../components/Brand";

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") || "";
  const [status, setStatus] = useState<"loading" | "success" | "error">(
    "loading",
  );
  const [message, setMessage] = useState("Confirming your email address…");

  useEffect(() => {
    let active = true;
    async function confirm() {
      if (!token) {
        setStatus("error");
        setMessage("This confirmation link is missing its token.");
        return;
      }
      try {
        const csrf = await request<{ csrf_token: string }>("/csrf");
        const result = await request<{ message: string }>("/verify-email", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": csrf.csrf_token,
          },
          body: JSON.stringify({ token }),
        });
        if (active) {
          setStatus("success");
          setMessage(result.message);
        }
      } catch (cause) {
        if (active) {
          setStatus("error");
          setMessage(
            cause instanceof Error
              ? cause.message
              : "Could not confirm this email.",
          );
        }
      }
    }
    void confirm();
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <main className="center-screen">
      <section className="verify-email-card">
        <Brand />
        <h1>
          {status === "success"
            ? "Email confirmed"
            : status === "error"
              ? "Confirmation link unavailable"
              : "Confirming your email"}
        </h1>
        <p>{message}</p>
        {status === "success" && (
          <Link className="primary verify-login-link" to="/login">
            Go to sign in
          </Link>
        )}
        {status === "error" && (
          <Link className="back-link" to="/login">
            Back to sign in
          </Link>
        )}
      </section>
    </main>
  );
}
