/**
 * Create the TLE materials request when a quote is approved.
 * A second approval does not add another request for the same quote.
 * If the materials table is not in the database yet, the approval still stands.
 */

import type { MaterialLine } from "../lib/materialsRequest";

export async function ensureMaterialsRequest(input: {
  estimateRef: string;
  scanId?: string | null;
  jobName: string;
  lines: MaterialLine[];
}): Promise<{ ok: true; created: boolean } | { ok: false; error: string }> {
  if (!input.estimateRef || input.lines.length === 0) return { ok: true, created: false };
  try {
    const existing = await fetch(`/api/beta/materials?estimate_ref=${encodeURIComponent(input.estimateRef)}`);
    const listed = await existing.json().catch(() => ({}));
    if (existing.ok && Array.isArray(listed?.data) && listed.data.length > 0) {
      return { ok: true, created: false };
    }
    const res = await fetch("/api/beta/materials", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        estimate_ref: input.estimateRef,
        scan_id: input.scanId || null,
        job_name: input.jobName,
        supplier_name: "TLE",
        notes: "Created when the quote was approved.",
        lines: input.lines,
        status: "draft",
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: typeof json?.error === "string" ? json.error : "The materials request was not saved." };
    }
    return { ok: true, created: true };
  } catch {
    return { ok: false, error: "The materials request could not be reached." };
  }
}
