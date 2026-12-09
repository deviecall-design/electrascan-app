import React from "react";
import { C, FONT } from "./desktop/tokens";
import { formatGstMoney } from "../lib/estimateTotal";
import type { EstimateVariance } from "../lib/estimateVariance";

function signedInc(amount: number) {
  if (amount === 0) return formatGstMoney(0, "inc");
  return `${amount < 0 ? "−" : "+"}${formatGstMoney(Math.abs(amount), "inc")}`;
}

function signedEx(amount: number) {
  return `${amount < 0 ? "−" : "+"}${formatGstMoney(Math.abs(amount), "ex")}`;
}

const CHANGE_LABEL = {
  added: "Added",
  removed: "Removed",
  increased: "Changed",
  decreased: "Changed",
} as const;

/** Internal comparison of a new estimate against the original. Not builder-facing. */
export default function EstimateVariancePanel({
  variance,
  mode = "detail",
}: {
  variance: EstimateVariance;
  mode?: "summary" | "detail";
}) {
  const against = variance.originalRef || "the original";
  return (
    <section aria-label={`Variance against ${against}`} style={{ margin: "0 0 16px" }}>
      <h2 style={{ margin: "0 0 4px", fontFamily: FONT.heading, fontSize: 16 }}>
        Variance against {against}
      </h2>
      <p style={{ margin: "0 0 12px", color: "#334155", fontSize: 14 }}>
        Internal comparison for Vesh. The builder does not see this.
      </p>
      <dl className="variation-money">
        <div>
          <dt>Original total</dt>
          <dd>{variance.originalIncGst == null ? "Not priced yet" : formatGstMoney(variance.originalIncGst, "inc")}</dd>
        </div>
        <div>
          <dt>Difference</dt>
          <dd>{variance.differenceIncGst == null ? "Not priced yet" : signedInc(variance.differenceIncGst)}</dd>
        </div>
        <div>
          <dt>New total</dt>
          <dd>{variance.nextIncGst == null ? "Not priced yet" : formatGstMoney(variance.nextIncGst, "inc")}</dd>
        </div>
      </dl>
      <p style={{ color: "#334155", fontSize: 13, marginTop: 0 }}>
        {variance.added} added · {variance.removed} removed · {variance.changed} changed. {variance.caption}
      </p>
      {mode === "detail" && variance.changes.length > 0 && (
        <div style={{ overflow: "auto", border: `1px solid ${C.border}`, borderRadius: 12, background: "#fff" }}>
          <table className="es-data-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead>
              <tr>
                {["Change", "Component", "Was", "Now", "Cost impact"].map(heading => (
                  <th key={heading} style={{ textAlign: "left", padding: 10, background: "#F8FAFC", color: "#334155", fontSize: 12 }}>{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {variance.changes.map(line => (
                <tr key={`${line.change}-${line.description}`}>
                  <td data-label="Change" style={{ padding: 10, borderTop: `1px solid ${C.border}` }}>{CHANGE_LABEL[line.change]}</td>
                  <td data-label="Component" style={{ padding: 10, borderTop: `1px solid ${C.border}` }}>{line.description}</td>
                  <td data-label="Was" style={{ padding: 10, borderTop: `1px solid ${C.border}` }}>{line.prevQty || "—"}</td>
                  <td data-label="Now" style={{ padding: 10, borderTop: `1px solid ${C.border}` }}>{line.newQty || "—"}</td>
                  <td data-label="Cost impact" style={{ padding: 10, borderTop: `1px solid ${C.border}`, fontWeight: 700 }}>{signedEx(line.delta)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
