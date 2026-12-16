/**
 * Collapse a scan's detected_items into one scan_symbol_counts row per symbol.
 * Prices stay off these rows. Counts are quantities.
 */

import { readDetectedItems, type StoredDetectedItem } from "./scanRecord.ts";

export const SYMBOL_COUNTS_MIGRATION = "20261216223000_scan_symbol_counts.sql";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  const slug = String(value || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return slug || "unlabelled";
}

function text(value: unknown, max: number): string {
  return String(value || "").trim().slice(0, max);
}

function firstText(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = text(record[key], 200);
    if (value) return value;
  }
  return "";
}

function qtyOf(item: StoredDetectedItem): number {
  const qty = Math.round(Number(item.qty) || 0);
  if (qty <= 0) return 0;
  return Math.min(qty, 1_000_000);
}

function roundConfidence(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function normaliseLegendRows(raw: unknown, tenantId?: string): SymbolRef[] {
  if (!Array.isArray(raw)) return [];
  const symbols: SymbolRef[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    if (tenantId && record.tenant_id && record.tenant_id !== tenantId) continue;
    const code = firstText(record, ["legend_code", "symbol"]);
    const pattern = firstText(record, ["symbol_pattern"]);
    const shortPattern = pattern.length > 0 && pattern.length <= 40 ? pattern : "";
    const label = code || shortPattern || firstText(record, ["classification", "legend_description", "description"]);
    if (!label) continue;
    const name = firstText(record, ["legend_description", "description", "classification", "symbol", "legend_code"]) || label;
    const category = firstText(record, ["category", "component_category", "component_type"]) || null;
    const id = typeof record.id === "string" && UUID_RE.test(record.id) ? record.id : null;
    symbols.push({
      id,
      symbolKey: symbolKey(code || shortPattern || label),
      name,
      category,
    });
  }
  return symbols;
}

function matchLegend(legend: SymbolRef[], key: string, name: string): SymbolRef | undefined {
  return legend.find(entry => entry.symbolKey === key)
    || legend.find(entry => entry.symbolKey === symbolKey(name));
}

function pickName(items: StoredDetectedItem[]): string {
  const names = items
    .map(item => text(item.desc, 200))
    .filter(name => name && name !== "Detected item");
  names.sort((a, b) => b.length - a.length);
  if (names[0]) return names[0];
  const symbol = items.map(item => text(item.symbol, 200)).find(Boolean);
  return symbol || "Symbol";
}

function pickCategory(items: StoredDetectedItem[], legend: SymbolRef | undefined): string | null {
  const category = items.map(item => text(item.category, 120)).find(Boolean);
  return category || legend?.category || null;
}

/**
 * One row per symbol_key. Two "GPO" marks on the same plan become one upsert
 * row so PostgREST does not hit the same conflict target twice.
 */
export function rowsFromDetectedItems(source: SymbolCountSource): SymbolCountRow[] {
  const items = readDetectedItems(source.detectedItems).filter(item => qtyOf(item) > 0);
  const groups = new Map<string, StoredDetectedItem[]>();
  for (const item of items) {
    const key = symbolKey(item.symbol || item.desc);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }

  const legend = source.legend || [];
  const rows: SymbolCountRow[] = [];
  for (const [key, group] of groups) {
    const name = pickName(group);
    const matched = matchLegend(legend, key, name);
    const live = group.filter(item => item.status !== "rejected");
    const confirmedItems = group.filter(item => item.status === "confirmed" || item.status === "added");
    const detectedCount = live.reduce((sum, item) => sum + qtyOf(item), 0);
    const reviewed = confirmedItems.length > 0 || live.length === 0;
    const confirmedCount = reviewed
      ? confirmedItems.reduce((sum, item) => sum + qtyOf(item), 0)
      : null;
    const status: SymbolCountStatus = live.length === 0
      ? "rejected"
      : confirmedItems.length > 0
        ? "confirmed"
        : "detected";
    const confidences = group
      .map(item => item.conf)
      .filter(value => Number.isFinite(value));
    const confidence = confidences.length
      ? roundConfidence(confidences.reduce((sum, value) => sum + value, 0) / confidences.length)
      : null;
    rows.push({
      tenant_id: source.tenantId,
      scan_id: source.scanId,
      estimate_ref: source.estimateRef ? text(source.estimateRef, 40) : null,
      drawing_file: source.drawingFile ? text(source.drawingFile, 500) : null,
      symbol_key: key,
      symbol_name: matched && name === "Symbol" ? text(matched.name, 200) : name,
      category: pickCategory(group, matched),
      legend_id: matched?.id || null,
      detected_count: detectedCount,
      confirmed_count: confirmedCount,
      status,
      confidence,
    });
  }

  rows.sort((a, b) => a.symbol_key.localeCompare(b.symbol_key));
  return rows;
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
  const groups = new Map<string, {
    symbol_name: string;
    category: string | null;
    detected: number;
    confirmed: number;
    sawConfirmed: boolean;
    scans: Set<string>;
    jobs: Set<string>;
  }>();

  rows.forEach((row, index) => {
    const key = text(row.symbol_key, 80) || `row-${index}`;
    const group = groups.get(key) || {
      symbol_name: text(row.symbol_name, 200) || key,
      category: row.category ? text(row.category, 120) : null,
      detected: 0,
      confirmed: 0,
      sawConfirmed: false,
      scans: new Set<string>(),
      jobs: new Set<string>(),
    };
    if (!groups.has(key)) groups.set(key, group);
    if (text(row.symbol_name, 200)) group.symbol_name = text(row.symbol_name, 200);
    if (!group.category && row.category) group.category = text(row.category, 120);
    group.detected += Math.max(0, Math.round(Number(row.detected_count) || 0));
    if (row.confirmed_count != null && Number.isFinite(Number(row.confirmed_count))) {
      group.sawConfirmed = true;
      group.confirmed += Math.max(0, Math.round(Number(row.confirmed_count)));
    }
    if (row.scan_id) group.scans.add(row.scan_id);
    if (row.estimate_ref) group.jobs.add(`ref:${row.estimate_ref}`);
    else if (row.scan_id) group.jobs.add(`scan:${row.scan_id}`);
  });

  return [...groups.entries()]
    .map(([key, group]) => ({
      symbol_key: key,
      symbol_name: group.symbol_name,
      category: group.category,
      detected_count: group.detected,
      confirmed_count: group.sawConfirmed ? group.confirmed : null,
      scans: group.scans.size,
      jobs: group.jobs.size,
    }))
    .sort((a, b) => a.symbol_key.localeCompare(b.symbol_key));
}

/** PostgREST / Postgres "table is not there yet". A missing column is not this. */
export function isMissingSymbolCountTable(result: { status?: number; error?: string | null; bodyText?: string; data?: { code?: string } | null } | string): boolean {
  const text = typeof result === "string"
    ? result
    : `${result.error || ""} ${result.bodyText || ""} ${result.data?.code || ""}`;
  if (/42703|column\s+\S+\s+does not exist/i.test(text)) return false;
  return /PGRST205|42P01|relation\s+\S+\s+does not exist|Could not find the table|schema cache/i.test(text);
}
