// Batched scan_symbol_counts writes for /api/beta/scans.
// One legend_library read per tenant per minute, then one upsert per scan.
// A missing table is ignored so scans keep saving before the migration runs.

import { adminRequest, VESH_TENANT_ID } from "./veshAdmin.js";
import {
  isMissingSymbolCountTable,
  persistSymbolCounts,
  SYMBOL_COUNTS_MIGRATION,
} from "../../lib/symbolReferenceCache.ts";

let loggedMissingTable = false;

async function loadLegend() {
  const result = await adminRequest("legend_library?select=*&order=id.asc&limit=2000");
  if (!result.ok) {
    if (isMissingSymbolCountTable(result)) return [];
    throw new Error(result.error || "legend lookup failed");
  }
  return Array.isArray(result.data) ? result.data : [];
}

async function writeRows(rows) {
  const result = await adminRequest("scan_symbol_counts?on_conflict=scan_id,symbol_key", {
    method: "POST",
    body: rows,
    prefer: "resolution=merge-duplicates,return=minimal",
  });
  if (!result.ok && isMissingSymbolCountTable(result)) {
    return { ok: false, missingTable: true, error: result.error || "" };
  }
  if (!result.ok) return { ok: false, missingTable: false, error: result.error || "" };
  return { ok: true, missingTable: false };
}

function noteMigration(result) {
  if (!result?.pendingMigration || loggedMissingTable) return;
  loggedMissingTable = true;
  console.error(
    `[ElectraScan] scan_symbol_counts is not in the database yet. Apply supabase/migrations/${SYMBOL_COUNTS_MIGRATION} in the SQL editor.`,
  );
}

/**
 * Starts the symbol-count upsert and returns immediately, except under Vitest
 * where the returned promise finishes the write so tests can see it.
 * The scan response does not wait on this in production.
 */
export function queueScanSymbolCounts(savedRow, detectedItems) {
  if (detectedItems == null || !savedRow?.id) return Promise.resolve();
  const job = persistSymbolCounts({
    tenantId: savedRow.tenant_id || VESH_TENANT_ID,
    scanId: savedRow.id,
    estimateRef: savedRow.estimate_ref ?? null,
    drawingFile: savedRow.file_name ?? null,
    detectedItems,
    loadLegend,
    writeRows,
  }).then(result => {
    noteMigration(result);
    return result;
  }).catch(error => {
    console.error("[ElectraScan] symbol counts were not stored", error && error.message);
    return { ok: false, stored: false, pendingMigration: false, rows: [] };
  });
  if (process.env.VITEST === "true") return job;
  void job;
  return Promise.resolve();
}
