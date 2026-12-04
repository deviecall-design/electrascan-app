import React from "react";
import { C, FONT } from "./tokens";

export interface MatchLineOption {
  id: string;
  label: string;
}

/**
 * Touch-sized controls for a symbol search.
 * The plan stays the main surface. This sheet only tunes and keeps the matches.
 */
export default function SymbolMatchControls({
  active,
  status,
  message,
  threshold,
  kept,
  rejectGroup,
  lines,
  target,
  canKeep,
  onToggle,
  onThreshold,
  onToggleRejectGroup,
  onKeepAll,
  onTarget,
  onKeep,
}: {
  active: boolean;
  status: "idle" | "searching" | "ready" | "error";
  message: string;
  threshold: number;
  kept: number;
  rejectGroup: boolean;
  lines: MatchLineOption[];
  target: string;
  canKeep: boolean;
  onToggle: () => void;
  onThreshold: (value: number) => void;
  onToggleRejectGroup: () => void;
  onKeepAll: () => void;
  onTarget: (value: string) => void;
  onKeep: () => void;
}) {
  return (
    <div className="es-match-sheet" aria-label="Find similar symbols">
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <button
          type="button"
          aria-pressed={active}
          onClick={onToggle}
          style={tap(active ? C.orange : "#fff", active ? "#fff" : C.text, !active)}
        >
          {active ? "Stop finding" : "Find all like this"}
        </button>
        {active && (
          <button
            type="button"
            aria-pressed={rejectGroup}
            onClick={onToggleRejectGroup}
            style={tap(rejectGroup ? "#b45309" : "#fff", rejectGroup ? "#fff" : C.text, !rejectGroup)}
          >
            Reject a group
          </button>
        )}
      </div>
      {active && (
        <p style={{ margin: 0, color: C.textMuted, fontSize: 14, lineHeight: 1.4 }}>
          {rejectGroup
            ? "Drag around the ones to drop. The rest stay."
            : "Drag a box around one symbol. ElectraScan finds the others on this page."}
        </p>
      )}
      {message && (
        <p role="status" style={{ margin: 0, fontSize: 14, color: status === "error" ? C.red : C.text }}>
          {message}
        </p>
      )}
      {status === "searching" && (
        <p role="status" style={{ margin: 0, color: C.textMuted, fontSize: 14 }}>Searching this page…</p>
      )}
      {status === "ready" && (
        <>
          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 14, color: C.text }}>
            Match strength {Math.round(threshold * 100)}%
            <input
              className="es-match-slider"
              type="range"
              min={50}
              max={98}
              step={1}
              value={Math.round(threshold * 100)}
              aria-valuemin={50}
              aria-valuemax={98}
              aria-valuenow={Math.round(threshold * 100)}
              aria-label="Match strength"
              onChange={event => onThreshold(Number(event.target.value) / 100)}
            />
          </label>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button type="button" onClick={onKeepAll} style={tap("#fff", C.text, true)}>Keep all</button>
            <span style={{ alignSelf: "center", fontSize: 14, color: C.textMuted }}>{kept} kept</span>
          </div>
          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 14 }}>
            Estimate line
            <select
              aria-label="Estimate line"
              value={target}
              onChange={event => onTarget(event.target.value)}
              style={field}
            >
              {lines.map(line => <option key={line.id} value={line.id}>{line.label}</option>)}
            </select>
          </label>
          <button type="button" disabled={!canKeep} onClick={onKeep} style={tap(C.orange, "#fff", false, !canKeep)}>
            Add {kept} to the estimate
          </button>
          <p style={{ margin: 0, color: C.textMuted, fontSize: 13, fontFamily: FONT.body }}>
            The count stays pending until a director or office admin approves it. Tap a box to drop that one.
          </p>
        </>
      )}
    </div>
  );
}

function tap(background: string, color: string, ghost: boolean, disabled = false): React.CSSProperties {
  return {
    minHeight: 44,
    padding: "0 14px",
    borderRadius: 10,
    border: `1px solid ${ghost ? C.border : background}`,
    background: disabled ? C.bgSoft : background,
    color: disabled ? C.textMuted : color,
    fontWeight: 600,
    fontSize: 16,
  };
}

const field: React.CSSProperties = {
  minHeight: 44,
  borderRadius: 10,
  border: `1px solid ${C.border}`,
  padding: "0 10px",
  fontSize: 16,
  background: C.bgCard,
  color: C.text,
};
