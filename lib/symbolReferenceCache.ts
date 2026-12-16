/**
 * Workspace symbol reference.
 *
 * Uploading 10 plans must not query legend_library once per symbol or once
 * per plan. The first lookup reads the library in one request. Later plans
 * in the same process reuse that list until the short TTL, or until a
 * legend write calls recordLegendLibraryWrite.
 */

import {
  isMissingSymbolCountTable,
  normaliseLegendRows,
  rowsFromDetectedItems,
  type SymbolCountRow,
  type SymbolRef,
} from "./scanSymbolCounts.ts";

export {
  isMissingSymbolCountTable,
  normaliseLegendRows,
  rowsFromDetectedItems,
  symbolKey,
  totalsBySymbol,
  SYMBOL_COUNTS_MIGRATION,
} from "./scanSymbolCounts.ts";

const TTL_MS = 60_000;

interface CacheEntry {
  at: number;
  symbols: SymbolRef[];
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<SymbolRef[]>>();

export function clearSymbolReferenceCache(tenantId?: string): void {
  if (!tenantId) {
    cache.clear();
    inflight.clear();
    return;
  }
  cache.delete(tenantId);
  inflight.delete(tenantId);
}

/** Drop the cached legend after a legend_library insert, update, or delete. */
export function recordLegendLibraryWrite(tenantId?: string): void {
  clearSymbolReferenceCache(tenantId);
}

export async function symbolReferenceFor(
  tenantId: string,
  load: (tenantId: string) => Promise<unknown>,
): Promise<SymbolRef[]> {
  const hit = cache.get(tenantId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.symbols;

  const existing = inflight.get(tenantId);
  if (existing) return existing;

  const pending = Promise.resolve()
    .then(() => load(tenantId))
    .then(raw => {
      const symbols = normaliseLegendRows(raw, tenantId);
      if (inflight.get(tenantId) === pending) {
        cache.set(tenantId, { at: Date.now(), symbols });
        inflight.delete(tenantId);
      }
      return symbols;
    })
    .catch(error => {
      if (inflight.get(tenantId) === pending) inflight.delete(tenantId);
      throw error;
    });

  inflight.set(tenantId, pending);
  return pending;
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
  const preview = rowsFromDetectedItems({
    tenantId: input.tenantId,
    scanId: input.scanId,
    estimateRef: input.estimateRef,
    drawingFile: input.drawingFile,
    detectedItems: input.detectedItems,
  });
  if (preview.length === 0) {
    return { ok: true, stored: false, pendingMigration: false, rows: [] };
  }

  let legend: SymbolRef[] = [];
  try {
    legend = await symbolReferenceFor(input.tenantId, input.loadLegend);
  } catch {
    legend = [];
  }

  const rows = rowsFromDetectedItems({
    tenantId: input.tenantId,
    scanId: input.scanId,
    estimateRef: input.estimateRef,
    drawingFile: input.drawingFile,
    detectedItems: input.detectedItems,
    legend,
  });

  let written: SymbolCountWriteResult;
  try {
    written = await input.writeRows(rows);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (isMissingSymbolCountTable(message)) {
      return { ok: true, stored: false, pendingMigration: true, rows };
    }
    return { ok: false, stored: false, pendingMigration: false, rows };
  }

  if (written.missingTable || (written.error && isMissingSymbolCountTable(written.error))) {
    return { ok: true, stored: false, pendingMigration: true, rows };
  }
  if (!written.ok) {
    return { ok: false, stored: false, pendingMigration: false, rows };
  }
  return { ok: true, stored: true, pendingMigration: false, rows };
}
