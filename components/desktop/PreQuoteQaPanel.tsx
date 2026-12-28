import React from "react";
import { C, FONT, RADIUS } from "./tokens";
import {
  jumpToQaLine,
  type PreQuoteQaResult,
} from "../../lib/preQuoteQa";

const ALL_CLEAR = "#047857";

export default function PreQuoteQaPanel({
  result,
  onJumpToLine,
}: {
  result: PreQuoteQaResult;
  onJumpToLine?: (id: number) => void;
}) {
  function jump(id: number) {
    if (onJumpToLine) {
      onJumpToLine(id);
      return;
    }
    jumpToQaLine(id);
  }

  return (
    <section
      aria-labelledby="pre-quote-qa-heading"
      className="es-pre-quote-qa"
      style={{
        border: `1px solid ${result.allClear ? ALL_CLEAR : C.amber}`,
        borderRadius: RADIUS.lg,
        padding: 16,
        marginBottom: 16,
        scrollMarginTop: 120,
        background: result.allClear ? "#ecfdf5" : C.amberSoft,
        color: C.text,
      }}
    >
      <h2
        id="pre-quote-qa-heading"
        style={{ margin: 0, fontFamily: FONT.heading, fontSize: 18, color: C.text }}
      >
        Pre-quote QA
      </h2>
      <p style={{ margin: "6px 0 12px", fontSize: 13, color: C.textMuted }}>
        Read-only checks before this quote is sent. Figures stay ex GST. These flags never block sending.
      </p>

      {result.allClear ? (
        <p role="status" style={{ margin: 0, fontWeight: 700, color: ALL_CLEAR }}>
          All clear. No pre-quote issues found.
        </p>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 12 }}>
          {result.checks.map(check => (
            <li
              key={check.id}
              style={{
                borderTop: `1px solid ${C.border}`,
                paddingTop: 10,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
                <span style={{ fontWeight: 700 }}>{check.label}</span>
                <span
                  aria-label={`${check.count} ${check.label.toLowerCase()}`}
                  style={{
                    minWidth: 28,
                    minHeight: 28,
                    padding: "0 8px",
                    borderRadius: 999,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontWeight: 800,
                    background: check.count > 0 ? C.amber : ALL_CLEAR,
                    color: "#fff",
                  }}
                >
                  {check.count}
                </span>
              </div>
              {check.count === 0 ? (
                <p style={{ margin: "6px 0 0", fontSize: 13, color: C.textMuted }}>None flagged.</p>
              ) : (
                <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                  {check.lines.map(line => (
                    <li
                      key={`${check.id}-${line.id}`}
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: 8,
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                    >
                      <span style={{ minWidth: 0, overflowWrap: "anywhere", fontSize: 14 }}>
                        {line.desc}
                        <span style={{ color: C.textMuted }}> · {line.reasons.join(" · ")}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => jump(line.id)}
                        aria-label={`Jump to ${line.desc} line ${line.id} (${check.label})`}
                        style={{
                          minHeight: 44,
                          padding: "0 12px",
                          borderRadius: 10,
                          border: `1px solid ${C.orangeDark}`,
                          background: C.bgCard,
                          color: C.orangeDark,
                          fontWeight: 700,
                          fontSize: 13,
                        }}
                      >
                        Jump to fix
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
