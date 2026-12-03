import React from "react";
import { C, FONT } from "./desktop/tokens";

/**
 * Load / fetch-error notice for a Supabase list or the job it belongs to.
 * A failed fetch must not look like an empty list, and it must not claim
 * the tables are missing. The wording is fixed so a raw PostgREST message
 * never lands in the page.
 */
export default function QueryBanner({
  loading,
  error,
  noun,
  onRetry,
}: {
  loading: boolean;
  error: boolean;
  noun: string;
  onRetry?: () => void;
}) {
  if (loading) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        style={panel}
      >
        Loading {noun}…
      </div>
    );
  }
  if (error) {
    return (
      <div role="alert" style={{ ...panel, ...errorPanel }}>
        <span>Could not load {noun}. This is not sample data.</span>
        {onRetry ? (
          <button type="button" onClick={onRetry} style={retryButton}>
            Retry
          </button>
        ) : null}
      </div>
    );
  }
  return null;
}

const panel: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
  flexWrap: "wrap",
  marginBottom: 16,
  padding: "12px 14px",
  borderRadius: 10,
  backgroundColor: C.bgSoft,
  color: C.text,
  fontFamily: FONT.body,
  fontSize: 14,
  fontWeight: 600,
};

const errorPanel: React.CSSProperties = {
  backgroundColor: "#FEF2F2",
  border: "1px solid #FECACA",
  color: "#9F1239",
};

const retryButton: React.CSSProperties = {
  minHeight: 44,
  padding: "0 16px",
  borderRadius: 8,
  border: "1px solid #9F1239",
  background: "#fff",
  color: "#9F1239",
  fontWeight: 700,
  fontFamily: FONT.heading,
};
