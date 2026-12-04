import React, { Suspense } from "react";
import { Outlet, useOutletContext } from "react-router-dom";

export function RouteFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      style={{ minHeight: 240, display: "grid", placeItems: "center", padding: 24, color: "#0f172a" }}
    >
      <p style={{ margin: 0, fontSize: 16 }}>Loading page</p>
    </div>
  );
}

/**
 * Code-split child routes. The parent outlet's context has to be passed on,
 * or a job tab renders with no job and the whole workspace unmounts.
 */
export default function LazyOutlet() {
  const context = useOutletContext();
  return (
    <Suspense fallback={<RouteFallback />}>
      <Outlet context={context} />
    </Suspense>
  );
}
