// Symbol-count runtime for API routes and the app.
// This file is plain ESM on purpose. Vercel's Node serverless runtime
// cannot import .ts from a .js handler, and that crash took down both
// /api/beta/scans and /api/beta/symbol-counts. Do not import a .ts file
// from here, or from any other file under api/.

export const SYMBOL_COUNTS_MIGRATION = "20261216223000_scan_symbol_counts.sql";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TTL_MS = 60_000;

const cache = new Map();
const inflight = new Map();

export function symbolKey(value) {
  const slug = String(value || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return slug || "unlabelled";
}

function text(value, max) {
  return String(value || "").trim().slice(0, max);
}

function firstText(record, keys) {
  for (const key of keys) {
    const value = text(record[key], 200);
    if (value) return value;
  }
  return "";
}

function num(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * Fields the count writer needs from a scans.detected_items payload.
 * Mirrors the qty / symbol / status rules in lib/scanRecord.ts without
 * importing that TypeScript module.
 */
export function normalizeDetectedItems(raw) {
  if (!Array.isArray(raw)) return [];
  const items = [];
  raw.forEach((row, index) => {
    if (!row || typeof row !== "object") return;
    const qty = num(row.qty);
    if (qty == null) return;
    const status = row.status === "ai" || row.status === "confirmed" || row.status === "added" || row.status === "rejected"
      ? row.status
      : undefined;
    items.push({
      id: num(row.id) ?? index + 1,
      symbol: typeof row.symbol === "string" ? row.symbol : "",
      qty,
      desc: typeof row.desc === "string"
        ? row.desc
        : typeof row.description === "string"
          ? row.description
          : "Detected item",
      conf: num(row.conf) ?? 0,
      ...(typeof row.category === "string" ? { category: row.category } : {}),
      ...(status ? { status } : {}),
    });
  });
  return items;
}

function qtyOf(item) {
  const qty = Math.round(Number(item.qty) || 0);
  if (qty <= 0) return 0;
  return Math.min(qty, 1_000_000);
}

function roundConfidence(value) {
  return Math.round(value * 10000) / 10000;
}

export function normaliseLegendRows(raw, tenantId) {
  if (!Array.isArray(raw)) return [];
  const symbols = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    if (tenantId && entry.tenant_id && entry.tenant_id !== tenantId) continue;
    const code = firstText(entry, ["legend_code", "symbol"]);
    const pattern = firstText(entry, ["symbol_pattern"]);
    const shortPattern = pattern.length > 0 && pattern.length <= 40 ? pattern : "";
    const label = code || shortPattern || firstText(entry, ["classification", "legend_description", "description"]);
    if (!label) continue;
    const name = firstText(entry, ["legend_description", "description", "classification", "symbol", "legend_code"]) || label;
    const category = firstText(entry, ["category", "component_category", "component_type"]) || null;
    const id = typeof entry.id === "string" && UUID_RE.test(entry.id) ? entry.id : null;
    symbols.push({
      id,
      symbolKey: symbolKey(code || shortPattern || label),
      name,
      category,
    });
  }
  return symbols;
}

function matchLegend(legend, key, name) {
  return legend.find(entry => entry.symbolKey === key)
    || legend.find(entry => entry.symbolKey === symbolKey(name));
}

function pickName(items) {
  const names = items
    .map(item => text(item.desc, 200))
    .filter(name => name && name !== "Detected item");
  names.sort((a, b) => b.length - a.length);
  if (names[0]) return names[0];
  const symbol = items.map(item => text(item.symbol, 200)).find(Boolean);
  return symbol || "Symbol";
}

function pickCategory(items, legend) {
  const category = items.map(item => text(item.category, 120)).find(Boolean);
  return category || legend?.category || null;
}

/**
 * One row per symbol_key. Two "GPO" marks on the same plan become one upsert
 * row so PostgREST does not hit the same conflict target twice.
 */
export function buildScanSymbolCountRows(source) {
  const items = normalizeDetectedItems(source.detectedItems).filter(item => qtyOf(item) > 0);
  const groups = new Map();
  for (const item of items) {
    const key = symbolKey(item.symbol || item.desc);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }

  const legend = source.legend || [];
  const rows = [];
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
    const status = live.length === 0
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

export const rowsFromDetectedItems = buildScanSymbolCountRows;

export function totalsBySymbol(rows) {
  const groups = new Map();

  rows.forEach((row, index) => {
    const key = text(row.symbol_key, 80) || `row-${index}`;
    const group = groups.get(key) || {
      symbol_name: text(row.symbol_name, 200) || key,
      category: row.category ? text(row.category, 120) : null,
      detected: 0,
      confirmed: 0,
      sawConfirmed: false,
      scans: new Set(),
      jobs: new Set(),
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
export function isMissingSymbolCountTable(result) {
  const detail = typeof result === "string"
    ? result
    : `${result.error || ""} ${result.bodyText || ""} ${result.data?.code || ""}`;
  if (/42703|column\s+\S+\s+does not exist/i.test(detail)) return false;
  return /PGRST205|42P01|relation\s+\S+\s+does not exist|Could not find the table|schema cache/i.test(detail);
}

export function clearSymbolReferenceCache(tenantId) {
  if (!tenantId) {
    cache.clear();
    inflight.clear();
    return;
  }
  cache.delete(tenantId);
  inflight.delete(tenantId);
}

/** Drop the cached legend after a legend_library insert, update, or delete. */
export function recordLegendLibraryWrite(tenantId) {
  clearSymbolReferenceCache(tenantId);
}

export async function symbolReferenceFor(tenantId, load) {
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

/**
 * Build every symbol row for one scan and hand them to a single writer.
 * A missing scan_symbol_counts table is reported and does not throw, so a
 * scan save still succeeds before the migration is applied.
 */
export async function persistSymbolCounts(input) {
  const preview = buildScanSymbolCountRows({
    tenantId: input.tenantId,
    scanId: input.scanId,
    estimateRef: input.estimateRef,
    drawingFile: input.drawingFile,
    detectedItems: input.detectedItems,
  });
  if (preview.length === 0) {
    return { ok: true, stored: false, pendingMigration: false, rows: [] };
  }

  let legend = [];
  try {
    legend = await symbolReferenceFor(input.tenantId, input.loadLegend);
  } catch {
    legend = [];
  }

  const rows = buildScanSymbolCountRows({
    tenantId: input.tenantId,
    scanId: input.scanId,
    estimateRef: input.estimateRef,
    drawingFile: input.drawingFile,
    detectedItems: input.detectedItems,
    legend,
  });

  let written;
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
