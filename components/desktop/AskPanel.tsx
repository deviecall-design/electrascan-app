/**
 * Phone-first chat. A bottom sheet below 1024px, a side panel on desktop.
 * Answers stream from /api/assistant. Source chips come from tool results.
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { X } from "lucide-react";
import { authIsDisabled } from "../../lib/authMode";
import { jobRefFromPath, suggestionsForPath } from "../../lib/assistant/suggestions";
import { supabase } from "../../services/supabaseClient";
import { C, FONT } from "./tokens";

function textOf(message: UIMessage): string {
  return message.parts.flatMap(part => (part.type === "text" ? [part.text] : [])).join("");
}

function sourceLabels(message: UIMessage): string[] {
  const labels: string[] = [];
  for (const part of message.parts) {
    if (!part.type.startsWith("tool-")) continue;
    const toolPart = part as { state?: string; output?: { source?: { label?: string } } };
    if (toolPart.state !== "output-available") continue;
    const label = toolPart.output?.source?.label;
    if (label && !labels.includes(label)) labels.push(label);
  }
  return labels;
}

export default function AskPanel({ onClose }: { onClose: () => void }) {
  const location = useLocation();
  const pathRef = useRef(location.pathname);
  pathRef.current = location.pathname;
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState("");

  const transport = useMemo(() => new DefaultChatTransport({
    api: "/api/assistant",
    body: () => ({
      jobRef: jobRefFromPath(pathRef.current),
      pathname: pathRef.current,
    }),
    headers: async () => {
      if (authIsDisabled()) return {};
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        return token ? { Authorization: `Bearer ${token}` } : {};
      } catch {
        return {};
      }
    },
  }), []);

  const { messages, sendMessage, status, stop, error } = useChat({ transport });
  const suggestions = suggestionsForPath(location.pathname);
  const busy = status === "submitted" || status === "streaming";

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const node = panelRef.current;
    inputRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab" || !node) return;
      const items = [...node.querySelectorAll<HTMLElement>("button, textarea, a[href]")].filter(el => !el.hasAttribute("disabled"));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  function ask(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    setDraft("");
    sendMessage({ text: question });
  }

  return (
    <div className="es-ask-root">
      <button type="button" className="es-ask-backdrop" aria-label="Close assistant" onClick={onClose} />
      <div
        ref={panelRef}
        id="ask-assistant"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ask-assistant-title"
        aria-busy={busy}
        className="es-ask-panel"
      >
        <header className="es-ask-header">
          <div>
            <h2 id="ask-assistant-title">Ask ElectraScan</h2>
            <p>Answers use this job's saved data only.</p>
          </div>
          <button type="button" className="es-ask-icon" onClick={onClose} aria-label="Close">
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="es-ask-log" role="log" aria-live="polite" aria-relevant="additions">
          {messages.length === 0 && (
            <div className="es-ask-empty">
              <p>Ask about the job you're on. Counts, scope, the contract total, variations, and rates come from this workspace.</p>
              <div className="es-ask-suggestions">
                {suggestions.map(question => (
                  <button key={question} type="button" onClick={() => ask(question)}>
                    {question}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map(message => {
            const text = textOf(message);
            const sources = message.role === "assistant" ? sourceLabels(message) : [];
            if (!text && sources.length === 0) return null;
            return (
              <article key={message.id} className={message.role === "user" ? "es-ask-user" : "es-ask-bot"}>
                <span className="es-ask-who">{message.role === "user" ? "You" : "ElectraScan"}</span>
                {text ? <p>{text}</p> : null}
                {sources.length > 0 && (
                  <ul className="es-ask-sources" aria-label="Sources">
                    {sources.map(label => <li key={label}>{label}</li>)}
                  </ul>
                )}
              </article>
            );
          })}
          {busy && <p className="es-ask-status">Checking this job's data…</p>}
          {status === "error" && (
            <p className="es-ask-status" role="alert">
              {error?.message && !/key|token|secret/i.test(error.message) ? error.message : "The assistant couldn't answer just now. Try again."}
            </p>
          )}
        </div>

        <form
          className="es-ask-form"
          onSubmit={event => {
            event.preventDefault();
            ask(draft);
          }}
        >
          <label htmlFor="ask-assistant-input" className="es-ask-sr">Question</label>
          <textarea
            ref={inputRef}
            id="ask-assistant-input"
            rows={2}
            value={draft}
            placeholder="Ask about this job"
            onChange={event => setDraft(event.target.value)}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                ask(draft);
              }
            }}
          />
          {busy ? (
            <button type="button" onClick={() => stop()}>Stop</button>
          ) : (
            <button type="submit" disabled={!draft.trim()}>Send</button>
          )}
        </form>
        <p className="es-ask-note" style={{ fontFamily: FONT.body, color: C.textMuted }}>
          Not a substitute for a licensed electrician on safety or AS/NZS 3000 calls.
        </p>
      </div>
    </div>
  );
}
