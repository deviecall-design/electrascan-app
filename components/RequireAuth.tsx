import React, { lazy, Suspense } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { installBetaAuthFetch } from "../lib/betaAuthFetch";

const LoginScreen = lazy(() => import("./LoginScreen"));

export function SessionCheck() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      style={{ minHeight: "100vh", display: "grid", placeItems: "center", color: "#475569" }}
    >
      Checking your session…
    </div>
  );
}

export default function RequireAuth() {
  const { session, loading, passwordRecovery, recoveryError } = useAuth();
  const location = useLocation();
  if (loading) return <SessionCheck />;
  // A recovery session is signed in, but the new password is not chosen yet.
  // An expired link has no session; keep the friendly error on screen.
  if (passwordRecovery || (!session && recoveryError)) {
    return (
      <Suspense fallback={<SessionCheck />}>
        <LoginScreen />
      </Suspense>
    );
  }
  if (!session) {
    const next = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  if (session.access_token) installBetaAuthFetch(session.access_token);
  return <Outlet />;
}
