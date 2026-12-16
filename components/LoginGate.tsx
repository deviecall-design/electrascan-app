import React, { lazy, Suspense, useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { safeNextPath } from "../lib/safeNext";
import { takeLoginRedirectHold } from "../lib/signOutNav";
import { RouteFallback } from "./LazyOutlet";

const LoginScreen = lazy(() => import("./LoginScreen"));

/** Login route. A recovery session stays here until a new password is saved. */
export default function LoginGate() {
  const { session, loading, passwordRecovery } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNextPath(params.get("next"));
  const holdRedirect = useRef<boolean | null>(null);
  if (holdRedirect.current === null) holdRedirect.current = takeLoginRedirectHold();
  useEffect(() => {
    if (passwordRecovery) return;
    if (holdRedirect.current) {
      if (!session) holdRedirect.current = false;
      return;
    }
    if (!loading && session) navigate(next, { replace: true });
  }, [loading, session, navigate, next, passwordRecovery]);
  if (loading) {
    return (
      <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", color: "#475569" }}>
        Checking your session…
      </div>
    );
  }
  return (
    <Suspense fallback={<RouteFallback />}>
      <LoginScreen />
    </Suspense>
  );
}
