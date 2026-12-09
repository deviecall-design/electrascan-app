/**
 * Ask button. Hidden unless the assistant is on.
 * Local dev shows it against the mock provider. Production stays hidden
 * until /api/config reports assistantEnabled.
 */

import React, { lazy, Suspense, useEffect, useState } from "react";
import { MessageCircle } from "lucide-react";
import { assistantUiForced } from "../../lib/assistant/uiFlag";

const AskPanel = lazy(() => import("./AskPanel"));

function initiallyEnabled(): boolean {
  if (assistantUiForced() != null) return assistantUiForced() === true;
  if (import.meta.env.MODE === "test") return false;
  return import.meta.env.DEV;
}

export default function AskAssistant() {
  const [enabled, setEnabled] = useState(initiallyEnabled);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (assistantUiForced() != null) return;
    if (import.meta.env.DEV || import.meta.env.MODE === "test") return;
    let cancelled = false;
    fetch("/api/config")
      .then(res => (res.ok ? res.json() : null))
      .then(json => {
        if (!cancelled) setEnabled(Boolean(json?.assistantEnabled));
      })
      .catch(() => {
        if (!cancelled) setEnabled(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!enabled) return null;

  return (
    <>
      <button
        type="button"
        className="es-ask-button es-btn-primary"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? "ask-assistant" : undefined}
        onClick={() => setOpen(true)}
        style={{
          flexShrink: 0,
          minHeight: 44,
          padding: "0 14px",
          borderRadius: 12,
          backgroundColor: "#1a45b8",
          color: "#fff",
          fontWeight: 700,
          fontSize: 14,
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
        }}
      >
        <MessageCircle size={18} aria-hidden="true" />
        Ask
      </button>
      {open && (
        <Suspense fallback={null}>
          <AskPanel onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
