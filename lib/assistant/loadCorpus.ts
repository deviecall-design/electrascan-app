/**
 * Server-only read of one workspace. Never imported by the browser bundle.
 * A non-Vesh workspace with no tenant column returns an error instead of every row.
 */

import { adminRequest, missingColumn } from "../../api/_lib/veshAdmin.js";
import { buildWorkspaceRead, rowsForWorkspace } from "./scope";
import type { AssistantCorpus, AssistantEstimate, AssistantRate, AssistantScan, AssistantVariationRow } from "./types";

const TABLES = [
  ["estimates", 100],
  ["scans", 100],
  ["rate_library", 500],
  ["variations", 100],
] as const;

async function readTable(table: string, workspaceId: string, limit: number) {
  const built = buildWorkspaceRead(table, workspaceId, limit);
  if ("error" in built) return { ok: false as const, error: built.error, rows: [] as unknown[] };
  const first = await adminRequest(built.path);
  if (first.ok) return { ok: true as const, error: null, rows: Array.isArray(first.data) ? first.data : [] };
  if (missingColumn(first, "tenant_id")) {
    if (!built.allowUnscopedFallback) {
      return {
        ok: false as const,
        error: "This workspace cannot be read without a tenant column. Refusing to search every workspace.",
        rows: [],
      };
    }
    const plain = await adminRequest(`${table}?select=*&limit=${limit}`);
    if (!plain.ok) return { ok: false as const, error: plain.error || "Could not read saved data.", rows: [] };
    return { ok: true as const, error: null, rows: Array.isArray(plain.data) ? plain.data : [] };
  }
  return { ok: false as const, error: first.error || "Could not read saved data.", rows: [] };
}

export async function loadCorpus(workspaceId: string): Promise<{ ok: true; corpus: AssistantCorpus } | { ok: false; error: string }> {
  const loaded = await Promise.all(TABLES.map(([table, limit]) => readTable(table, workspaceId, limit)));
  const failed = loaded.find(result => !result.ok);
  if (failed && !failed.ok) return { ok: false, error: failed.error };
  const [estimates, scans, rates, variations] = loaded.map(result => result.rows);
  const corpus: AssistantCorpus = {
    workspaceId,
    estimates: rowsForWorkspace(estimates as AssistantEstimate[], workspaceId),
    scans: rowsForWorkspace(scans as AssistantScan[], workspaceId),
    rates: rowsForWorkspace(rates as AssistantRate[], workspaceId),
    variations: rowsForWorkspace(variations as AssistantVariationRow[], workspaceId),
  };
  return { ok: true, corpus };
}
