/**
 * Workspace symbol reference.
 *
 * Uploading 10 plans must not query legend_library once per symbol or once
 * per plan. The first lookup reads the library in one request. Later plans
 * in the same process reuse that list until the short TTL, or until a
 * legend write calls recordLegendLibraryWrite.
 *
 * The cache and writer live in api/_lib/symbolCountsCore.js. API routes
 * import that file directly. This module is the typed entry for the app.
 */

import {
  clearSymbolReferenceCache as clearSymbolReferenceCacheCore,
  persistSymbolCounts as persistSymbolCountsCore,
  recordLegendLibraryWrite as recordLegendLibraryWriteCore,
  symbolReferenceFor as symbolReferenceForCore,
} from "../api/_lib/symbolCountsCore.js";
import type { SymbolCountRow, SymbolRef } from "./scanSymbolCounts.ts";

export {
  isMissingSymbolCountTable,
  normaliseLegendRows,
  rowsFromDetectedItems,
  symbolKey,
  totalsBySymbol,
  SYMBOL_COUNTS_MIGRATION,
} from "./scanSymbolCounts.ts";

export type { SymbolCountRow, SymbolRef } from "./scanSymbolCounts.ts";

export function clearSymbolReferenceCache(tenantId?: string): void {
  clearSymbolReferenceCacheCore(tenantId);
}

/** Drop the cached legend after a legend_library insert, update, or delete. */
export function recordLegendLibraryWrite(tenantId?: string): void {
  recordLegendLibraryWriteCore(tenantId);
}

export async function symbolReferenceFor(
  tenantId: string,
  load: (tenantId: string) => Promise<unknown>,
): Promise<SymbolRef[]> {
  return symbolReferenceForCore(tenantId, load);
}

export interface SymbolCountWriteResult {
  ok: boolean;
  missingTable?: boolean;
  error?: string;
}

export interface PersistSymbolCountsResult {
  ok: boolean;
  stored: boolean;
  pendingMigration: boolean;
  rows: SymbolCountRow[];
}

/**
 * Build every symbol row for one scan and hand them to a single writer.
 * A missing scan_symbol_counts table is reported and does not throw, so a
 * scan save still succeeds before the migration is applied.
 */
export async function persistSymbolCounts(input: {
  tenantId: string;
  scanId: string;
  estimateRef?: string | null;
  drawingFile?: string | null;
  detectedItems: unknown;
  loadLegend: (tenantId: string) => Promise<unknown>;
  writeRows: (rows: SymbolCountRow[]) => Promise<SymbolCountWriteResult>;
}): Promise<PersistSymbolCountsResult> {
  return persistSymbolCountsCore(input);
}
