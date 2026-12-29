/**
 * Pre-quote QA checks. Read-only: they flag takeoff issues and never
 * change pricing, GST, or whether a quote can be sent.
 *
 * Unpriced follows draft PR #20: a billable line with no rate-library match
 * and no typed price is unpriced. An assembly match also counts as priced,
 * because that is how this workspace prices a line today.
 */

import { matchAssembly, type Assembly } from "./assemblies";
import type { StoredDetectedItem } from "./scanRecord";
import type { RateLike } from "./takeoff";

/** Review classification treats scores under 75% as needing a look. */
export const LOW_CONFIDENCE = 0.75;

export type PreQuoteCheckId = "unconfirmed" | "unpriced" | "duplicates";

export interface PreQuoteQaLine {
  id: number;
  desc: string;
  reasons: string[];
}

export interface PreQuoteCheck {
  id: PreQuoteCheckId;
  label: string;
  count: number;
  lines: PreQuoteQaLine[];
}

export interface PreQuoteQaResult {
  checks: PreQuoteCheck[];
  flaggedCount: number;
  allClear: boolean;
}

export interface PreQuoteQaOptions {
  rates?: RateLike[];
  assemblies?: Assembly[];
}

export function qaLineDomId(id: number): string {
  return `qa-line-${id}`;
}

export function jumpToQaLine(id: number): boolean {
  if (typeof document === "undefined") return false;
  const el = document.getElementById(qaLineDomId(id));
  if (!el) return false;
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  if (el instanceof HTMLElement) el.focus();
  return true;
}

function liveItems(items: StoredDetectedItem[]): StoredDetectedItem[] {
  return items.filter(item => item.status !== "rejected");
}

function confidenceUnit(conf: number): number {
  return conf > 1 ? conf / 100 : conf;
}

function hasConfidence(item: StoredDetectedItem): boolean {
  return typeof item.conf === "number" && Number.isFinite(item.conf);
}

function isLowConfidence(item: StoredDetectedItem): boolean {
  if (!hasConfidence(item)) return false;
  return confidenceUnit(item.conf) < LOW_CONFIDENCE;
}

function isUnconfirmed(item: StoredDetectedItem): boolean {
  return item.status !== "confirmed" && item.status !== "added";
}

function libraryHit(code: string, rates: RateLike[]): RateLike | undefined {
  const key = code.trim().toLowerCase();
  if (!key) return undefined;
  return rates.find(rate => rate.code.trim().toLowerCase() === key && rate.rate > 0);
}

/**
 * Same unmatched-line rule as draft PR #20, plus an assembly match.
 * A stored AI unit price with no rate code is not a match.
 * When the rate library is empty, a stored rate code still counts.
 */
export function hasRateOrAssemblyMatch(
  item: StoredDetectedItem,
  options: PreQuoteQaOptions = {},
): boolean {
  if (item.manualPrice && (item.unitPrice ?? 0) > 0) return true;
  const rates = Array.isArray(options.rates) ? options.rates : [];
  const code = (item.rateCode || "").trim();
  if (code && (rates.length === 0 || libraryHit(code, rates))) return true;
  const assemblies = options.assemblies;
  return Boolean(matchAssembly(item, assemblies && assemblies.length ? assemblies : undefined));
}

function normDesc(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function hasGroup(item: StoredDetectedItem): boolean {
  return Boolean((item.group || "").trim());
}

function lineLabel(item: StoredDetectedItem): string {
  return item.desc || item.symbol || `Line ${item.id}`;
}

function pushLine(
  map: Map<number, PreQuoteQaLine>,
  item: StoredDetectedItem,
  reason: string,
) {
  const current = map.get(item.id);
  if (current) {
    if (!current.reasons.includes(reason)) current.reasons.push(reason);
    return;
  }
  map.set(item.id, { id: item.id, desc: lineLabel(item), reasons: [reason] });
}

function toCheck(id: PreQuoteCheckId, label: string, map: Map<number, PreQuoteQaLine>): PreQuoteCheck {
  const lines = [...map.values()];
  return { id, label, count: lines.length, lines };
}

export function runPreQuoteQa(
  items: StoredDetectedItem[],
  options: PreQuoteQaOptions = {},
): PreQuoteQaResult {
  const live = liveItems(items);
  const unconfirmed = new Map<number, PreQuoteQaLine>();
  const unpriced = new Map<number, PreQuoteQaLine>();
  const duplicates = new Map<number, PreQuoteQaLine>();

  for (const item of live) {
    if (isUnconfirmed(item)) {
      pushLine(unconfirmed, item, "Not confirmed yet");
    }
    if (isLowConfidence(item)) {
      const pct = Math.round(confidenceUnit(item.conf) * 100);
      pushLine(unconfirmed, item, `Low confidence (${pct}%)`);
    }
    if (item.qty === 0) {
      pushLine(unpriced, item, "Zero count");
    } else if (item.qty > 0 && !hasRateOrAssemblyMatch(item, options)) {
      pushLine(unpriced, item, "Unpriced — no rate or assembly match");
    }
    const assemblies = options.assemblies ?? [];
    const assembly = matchAssembly(item, assemblies.length ? assemblies : undefined);
    if (!assembly && !hasGroup(item)) {
      pushLine(duplicates, item, "Ungrouped — no assembly or group");
    } else if (!assembly && (item.group || "").trim().toLowerCase() === "other") {
      pushLine(duplicates, item, "Ungrouped — no assembly or group");
    }
  }

  const byDesc = new Map<string, StoredDetectedItem[]>();
  for (const item of live) {
    const key = `${(item.symbol || "").trim().toLowerCase()}|${normDesc(item.desc || "")}`;
    if (!normDesc(item.desc || "") && !(item.symbol || "").trim()) continue;
    const list = byDesc.get(key) ?? [];
    list.push(item);
    byDesc.set(key, list);
  }
  for (const group of byDesc.values()) {
    if (group.length < 2) continue;
    for (const item of group) {
      pushLine(duplicates, item, "Duplicate line");
    }
  }

  const checks = [
    toCheck("unconfirmed", "Unconfirmed or low-confidence", unconfirmed),
    toCheck("unpriced", "Unpriced or zero count", unpriced),
    toCheck("duplicates", "Duplicate or ungrouped", duplicates),
  ];
  const flaggedCount = checks.reduce((sum, check) => sum + check.count, 0);
  return { checks, flaggedCount, allClear: flaggedCount === 0 };
}
