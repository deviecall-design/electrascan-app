/**
 * Read-only answers from one workspace and one job.
 * The model cannot pass a workspace id. Callers bind the corpus first,
 * and every tool filters again before it counts or prices anything.
 */

import { contractIsFrozen, quoteContract } from "../estimateTotal";
import { resolveJobTarget } from "../jobLink";
import { formatAud } from "../quoteTotals";
import { savedContract } from "../savedContract";
import { readDetectedItems, type StoredDetectedItem } from "../scanRecord";
import { readScopeFromEstimate, type ScopeOfWorks } from "../scopeOfWorks";
import { groupForItem, type TakeoffGroupId } from "../takeoff";
import { estimateRef, variationChain, type VariationLine } from "../variationDiff";
import { rowsForWorkspace } from "./scope";
import type {
  AssistantCorpus,
  AssistantEstimate,
  AssistantRate,
  AssistantScan,
  AssistantToolResult,
} from "./types";

const GROUPS = new Set(["gpo", "downlight", "data", "smoke", "switchboard", "other"]);

export function scopeCorpus(corpus: AssistantCorpus): AssistantCorpus {
  return {
    workspaceId: corpus.workspaceId,
    estimates: rowsForWorkspace(corpus.estimates, corpus.workspaceId),
    scans: rowsForWorkspace(corpus.scans, corpus.workspaceId),
    rates: rowsForWorkspace(corpus.rates, corpus.workspaceId),
    variations: rowsForWorkspace(corpus.variations, corpus.workspaceId),
  };
}

function notFound(): AssistantToolResult {
  return { found: false, summary: "", source: null };
}

function found(summary: string, label: string, kind: NonNullable<AssistantToolResult["source"]>["kind"]): AssistantToolResult {
  return { found: true, summary, source: { label, kind } };
}

function latestScan(scans: AssistantScan[]): AssistantScan | null {
  if (scans.length === 0) return null;
  return [...scans].sort((a, b) => {
    const left = Date.parse(a.started_at || "") || 0;
    const right = Date.parse(b.started_at || "") || 0;
    return left - right;
  })[scans.length - 1];
}

function jobOf(corpus: AssistantCorpus, jobRef: string | null) {
  const scoped = scopeCorpus(corpus);
  if (!jobRef) return { scoped, estimate: null as AssistantEstimate | null, scans: [] as AssistantScan[] };
  const resolved = resolveJobTarget(jobRef, scoped.scans, scoped.estimates);
  return { scoped, estimate: resolved.estimate, scans: resolved.scans };
}

function refOf(estimate: AssistantEstimate | null, scans: AssistantScan[]): string {
  if (estimate) return estimateRef(estimate);
  return scans[0]?.estimate_ref || "this job";
}

interface LeveledItem extends StoredDetectedItem {
  level: string;
}

function leveledItems(raw: unknown): LeveledItem[] {
  const items = readDetectedItems(raw);
  const rows = Array.isArray(raw) ? raw : [];
  return items.map(item => {
    const source = rows.find(row => row && typeof row === "object" && (row as { id?: unknown }).id === item.id) as { level?: unknown } | undefined;
    const explicit = typeof source?.level === "string" ? source.level.trim() : "";
    return { ...item, level: explicit || (item.room || "").trim() };
  });
}

export function levelNumber(value: string): string | null {
  const text = value.toLowerCase().replace(/[_-]+/g, " ").trim();
  const word = text.match(/\b(?:level|lvl|floor|fl)\s*(\d+)\b/);
  if (word) return word[1];
  const short = text.match(/\bl\s*(\d+)\b/);
  if (short) return short[1];
  if (/^\d+$/.test(text)) return text;
  return null;
}

export function levelsMatch(stored: string, asked: string): boolean {
  const left = stored.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const right = asked.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (!left || !right) return false;
  if (left === right) return true;
  const a = levelNumber(stored);
  const b = levelNumber(asked);
  return Boolean(a && b && a === b);
}

function groupId(symbol: string | undefined): TakeoffGroupId | null {
  if (!symbol) return null;
  const key = symbol.trim().toLowerCase();
  if (GROUPS.has(key)) return key as TakeoffGroupId;
  if (key.includes("gpo") || key.includes("power point") || key.includes("outlet")) return "gpo";
  if (key.includes("downlight") || key.includes("light")) return "downlight";
  if (key.includes("smoke")) return "smoke";
  if (key.includes("data") || key.includes("cat6")) return "data";
  if (key.includes("switchboard") || key === "db") return "switchboard";
  return null;
}

export function getTakeoff(
  corpus: AssistantCorpus,
  jobRef: string | null,
  input: { symbol?: string; level?: string } = {},
): AssistantToolResult {
  const { estimate, scans } = jobOf(corpus, jobRef);
  const current = latestScan(scans);
  const items = leveledItems(current?.detected_items).filter(item => item.status !== "rejected" && item.qty > 0);
  if (items.length === 0) return notFound();
  const reference = refOf(estimate, scans);
  const wantedGroup = groupId(input.symbol);
  const wantedLevel = (input.level || "").trim();
  let pool = wantedGroup ? items.filter(item => groupForItem(item) === wantedGroup) : items;
  if (wantedLevel) {
    const located = items.filter(item => item.level);
    if (located.length === 0) return notFound();
    pool = pool.filter(item => item.level && levelsMatch(item.level, wantedLevel));
  }
  const count = pool.reduce((sum, item) => sum + item.qty, 0);
  const noun = wantedGroup === "gpo" ? "GPOs" : wantedGroup === "downlight" ? "downlights" : wantedGroup === "data" ? "data points" : wantedGroup === "smoke" ? "smoke alarms" : wantedGroup === "switchboard" ? "switchboards" : "symbols";
  const where = wantedLevel ? ` on ${wantedLevel}` : "";
  const place = wantedLevel || "Takeoff";
  return found(
    `There are ${count} ${noun}${where}.`,
    `From takeoff on ${reference}, ${place}`,
    "takeoff",
  );
}

export function getQuote(corpus: AssistantCorpus, jobRef: string | null): AssistantToolResult {
  const { estimate, scans } = jobOf(corpus, jobRef);
  if (!estimate) return notFound();
  const items = readDetectedItems(latestScan(scans)?.detected_items);
  const frozen = contractIsFrozen(estimate);
  const saved = savedContract({
    items: frozen ? [] : items,
    subtotal: estimate.subtotal,
    marginPct: estimate.margin_pct,
    value: estimate.value,
    locked: frozen,
  });
  const quoted = quoteContract(estimate, frozen ? [] : items);
  const reference = refOf(estimate, scans);
  const inc = frozen ? saved.incGst : quoted.incGst;
  if (!(inc > 0)) return notFound();
  if (frozen) {
    return found(
      `The approved contract total is $${formatAud(saved.incGst)} inc GST.`,
      `From quote ${reference}, frozen contract total`,
      "quote",
    );
  }
  return found(
    `There is no approved contract yet. The live estimate total is $${formatAud(quoted.incGst)} inc GST.`,
    `From quote ${reference}, live estimate`,
    "quote",
  );
}

const SCOPE_STOP = new Set([
  "what", "whats", "what's", "is", "are", "the", "and", "for", "from", "this", "that", "quote",
  "scope", "excluded", "exclusion", "exclusions", "included", "inclusion", "inclusions", "our", "job",
]);

function contentWords(topic: string): string[] {
  return topic.toLowerCase().replace(/[^a-z0-9/]+/g, " ").split(/\s+/).filter(word => word.length > 2 && !SCOPE_STOP.has(word));
}

function lineHits(scope: ScopeOfWorks, words: string[]) {
  const exclusions = scope.exclusions.filter(line => words.some(word => line.toLowerCase().includes(word)));
  const inclusions = scope.inclusions.flatMap(section => section.lines.filter(line => words.some(word => line.toLowerCase().includes(word))));
  return { exclusions, inclusions };
}

export function getScope(
  corpus: AssistantCorpus,
  jobRef: string | null,
  input: { topic?: string } = {},
): AssistantToolResult {
  const { estimate, scans } = jobOf(corpus, jobRef);
  const scope = readScopeFromEstimate(estimate);
  if (!scope) return notFound();
  const reference = refOf(estimate, scans);
  const topic = (input.topic || "").trim();
  const words = contentWords(topic);
  const cite = `From quote ${reference}, Scope`;
  if (words.length === 0) {
    const lines = scope.exclusions.slice(0, 8);
    if (lines.length === 0) return notFound();
    return found(`Excluded: ${lines.join("; ")}.`, cite, "scope");
  }
  const hits = lineHits(scope, words);
  if (hits.exclusions.length === 0 && hits.inclusions.length === 0) return notFound();
  if (hits.exclusions.length > 0 && hits.inclusions.length === 0) {
    return found(`No. Excluded: ${hits.exclusions.join("; ")}.`, cite, "scope");
  }
  if (hits.inclusions.length > 0 && hits.exclusions.length === 0) {
    return found(`Yes. Included: ${hits.inclusions.join("; ")}.`, cite, "scope");
  }
  return found(
    `Included: ${hits.inclusions.join("; ")}. Excluded: ${hits.exclusions.join("; ")}.`,
    cite,
    "scope",
  );
}

function variationIndex(label: string, count: number): number | null {
  const text = label.trim();
  if (!text) return count === 1 ? 0 : count - 1;
  if (/^x$/i.test(text)) return null;
  const number = text.match(/\d+/);
  if (number) {
    const index = Number(number[0]) - 1;
    return index >= 0 && index < count ? index : null;
  }
  return null;
}

function describeChange(line: VariationLine): string {
  if (line.change === "added") return `added ${line.newQty} × ${line.description}`;
  if (line.change === "removed") return `removed ${line.prevQty} × ${line.description}`;
  return `${line.change} ${line.description} from ${line.prevQty} to ${line.newQty}`;
}

export function getVariation(
  corpus: AssistantCorpus,
  jobRef: string | null,
  input: { label?: string } = {},
): AssistantToolResult {
  const { estimate, scans } = jobOf(corpus, jobRef);
  if (scans.length === 0) return notFound();
  const chain = variationChain(scans, undefined, scopeCorpus(corpus).rates);
  const versions = chain.slice(1);
  if (versions.length === 0) return notFound();
  const index = variationIndex(input.label || "", versions.length);
  if (index == null) return notFound();
  const chosen = versions[index];
  if (!chosen || chosen.changes.length === 0) return notFound();
  const reference = refOf(estimate, scans);
  const number = index + 1;
  const lines = chosen.changes.slice(0, 8).map(describeChange);
  return found(`Variation ${number} ${lines.join("; ")}.`, `From variation ${number} on ${reference}`, "variation");
}

function rateScore(rate: AssistantRate, query: string): number {
  const blob = `${rate.code} ${rate.description} ${rate.category || ""}`.toLowerCase();
  const text = query.toLowerCase().trim();
  if (!text) return 0;
  if (blob.includes(text)) return 4;
  const words = text.split(/\s+/).filter(word => word.length > 2 && !["our", "the", "for", "rate", "what", "whats"].includes(word));
  if (words.length === 0) return 0;
  if (words.every(word => blob.includes(word))) return 3;
  const hits = words.filter(word => blob.includes(word)).length;
  return hits > 0 ? hits : 0;
}

export function getRate(corpus: AssistantCorpus, input: { query?: string } = {}): AssistantToolResult {
  const rates = rowsForWorkspace(corpus.rates, corpus.workspaceId);
  const query = (input.query || "").trim();
  if (!query) return notFound();
  const ranked = rates
    .map(rate => ({ rate, score: rateScore(rate, query) }))
    .filter(row => row.score > 0)
    .sort((a, b) => b.score - a.score);
  if (ranked.length === 0) return notFound();
  const best = ranked[0].score;
  const ties = ranked.filter(row => row.score === best).slice(0, 3);
  if (ties.length > 1 && new Set(ties.map(row => row.rate.rate)).size > 1) {
    const listed = ties.map(row => `${row.rate.code} ${row.rate.description} $${formatAud(row.rate.rate)} ex GST`).join("; ");
    return found(`More than one rate matches. ${listed}.`, "From the rate library", "rate");
  }
  const rate = ties[0].rate;
  const unit = rate.unit || "ea";
  const labour = rate.labour && rate.labour > 0 ? ` Labour allowance $${formatAud(rate.labour)} ex GST.` : "";
  return found(
    `The rate for ${rate.description} is $${formatAud(rate.rate)} ex GST per ${unit} (${rate.code}).${labour}`,
    `From the rate library, ${rate.code}`,
    "rate",
  );
}
