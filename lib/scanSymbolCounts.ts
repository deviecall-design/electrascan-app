/**
 * Collapse a scan's detected_items into one scan_symbol_counts row per symbol.
 * Prices stay off these rows. Counts are quantities.
 *
 * The runtime lives in api/_lib/symbolCountsCore.js so Node API handlers can
 * import it. These wrappers keep the TypeScript types for the app.
 */

import {
  SYMBOL_COUNTS_MIGRATION as SYMBOL_COUNTS_MIGRATION_CORE,
  buildScanSymbolCountRows,
  isMissingSymbolCountTable as isMissingSymbolCountTableCore,
  normaliseLegendRows as normaliseLegendRowsCore,
  symbolKey as symbolKeyCore,
  totalsBySymbol as totalsBySymbolCore,
} from "../api/_lib/symbolCountsCore.js";

export const SYMBOL_COUNTS_MIGRATION: string = SYMBOL_COUNTS_MIGRATION_CORE;

export type SymbolCountStatus = "detected" | "confirmed" | "rejected";

export interface SymbolRef {
  id: string | null;
  symbolKey: string;
  name: string;
  category: string | null;
}

export interface SymbolCountRow {
  tenant_id: string;
  scan_id: string;
  estimate_ref: string | null;
  drawing_file: string | null;
  symbol_key: string;
  symbol_name: string;
  category: string | null;
  legend_id: string | null;
  detected_count: number;
  confirmed_count: number | null;
  status: SymbolCountStatus;
  confidence: number | null;
}

export interface SymbolCountSource {
  tenantId: string;
  scanId: string;
  estimateRef?: string | null;
  drawingFile?: string | null;
  detectedItems: unknown;
  legend?: SymbolRef[];
}

export function symbolKey(value: unknown): string {
  return symbolKeyCore(value);
}

export function normaliseLegendRows(raw: unknown, tenantId?: string): SymbolRef[] {
  return normaliseLegendRowsCore(raw, tenantId);
}

/** One row per symbol_key for a single scan. */
export function rowsFromDetectedItems(source: SymbolCountSource): SymbolCountRow[] {
  return buildScanSymbolCountRows(source);
}

export interface SymbolTotal {
  symbol_key: string;
  symbol_name: string;
  category: string | null;
  detected_count: number;
  confirmed_count: number | null;
  scans: number;
  jobs: number;
}

/** Sum matching rows by symbol, across scans and estimate refs. */
export function totalsBySymbol(rows: Array<Partial<SymbolCountRow>>): SymbolTotal[] {
  return totalsBySymbolCore(rows);
}

/** PostgREST / Postgres "table is not there yet". A missing column is not this. */
export function isMissingSymbolCountTable(result: { status?: number; error?: string | null; bodyText?: string; data?: { code?: string } | null } | string): boolean {
  return isMissingSymbolCountTableCore(result);
}
