import { useEffect, useState } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
} from "react-router-dom";
import "./App.css";
import "./dialog.css";
import "./verification-note.css";
import { ApiRequestError, request } from "./shared/api";
import type { User } from "./shared/types";
import { LoginPage } from "./pages/auth/LoginPage";
import { RegisterPage } from "./pages/auth/RegisterPage";
import { VerifyEmailPage } from "./pages/auth/VerifyEmailPage";
import { LandingPage } from "./pages/landing/LandingPage";
import { AboutPage } from "./pages/about/AboutPage";
import { GuestPage } from "./pages/guest/GuestPage";
import { DashboardPage } from "./pages/dashboard/DashboardPage";
import { DocumentPage } from "./pages/document/DocumentPage";
import { ProfilePage } from "./pages/profile/ProfilePage";

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function initializeSession() {
      try {
        const result = await request<{ user: User }>("/me");
        if (active) setUser(result.user);
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setReady(true);
      }
    }

    void initializeSession();

    return () => {
      active = false;
    };
  }, []);

  async function authenticate(
    path: "/login" | "/register",
    email: string,
    password: string,
  ): Promise<boolean | "email_unverified"> {
    setError("");
    try {
      const csrf = await request<{ csrf_token: string }>("/csrf");
      const result = await request<{ user?: User; csrf_token?: string }>(path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf.csrf_token,
        },
        body: JSON.stringify({ email, password }),
      });
      // Registration creates an account; login establishes the session.
      if (path === "/register") return true;
      if (result.user) setUser(result.user);
      return true;
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Something went wrong.",
      );
      if (
        cause instanceof ApiRequestError &&
        cause.code === "EMAIL_NOT_VERIFIED"
      )
        return "email_unverified";
    }
    return false;
  }

  async function logout() {
    try {
      const csrf = await request<{ csrf_token: string }>("/csrf");
      await request("/logout", {
        method: "POST",
        headers: { "X-CSRF-Token": csrf.csrf_token },
      });
      setUser(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not log out.");
    }
  }

  if (!ready)
    return (
      <main className="center-screen">
        <p>Loading Retraction Checker…</p>
      </main>
    );
  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/login"
          element={
            user ? (
              <Navigate to="/" replace />
            ) : (
              <LoginPage
                error={error}
                onSubmit={(e, p) => authenticate("/login", e, p)}
              />
            )
          }
        />
        <Route
          path="/register"
          element={
            user ? (
              <Navigate to="/" replace />
            ) : (
              <RegisterPage
                error={error}
                onSubmit={(e, p) => authenticate("/register", e, p)}
              />
            )
          }
        />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route
          path="/"
          element={
            user ? (
              <DashboardPage
                user={user}
                onLogout={logout}
                error={error}
                setError={setError}
              />
            ) : (
              <LandingPage />
            )
          }
        />
        <Route
          path="/profile"
          element={
            user ? (
              <ProfilePage user={user} onLogout={logout} />
            ) : (
              <Navigate to="/login" replace />
            )
          }
        />
        <Route path="/try" element={<GuestPage />} />
        <Route path="/guest/reports/:id" element={<DocumentPage guest />} />
        <Route
          path="/documents/:id"
          element={user ? <DocumentPage /> : <Navigate to="/login" replace />}
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}


export default App;
