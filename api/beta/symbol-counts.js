// Saved symbol counts for the signed-in workspace.
// Optional filters: symbol, scan_id, estimate_ref.
// The body is the matching rows plus a total per symbol across jobs.

import { isUuid, readVesh, requireBeta, sendResult } from "../_lib/veshAdmin.js";
import {
  isMissingSymbolCountTable,
  symbolKey,
  SYMBOL_COUNTS_MIGRATION,
  totalsBySymbol,
} from "../../lib/symbolReferenceCache.ts";

function requestUrl(req) {
  try {
    return new URL(req.url || "/", "http://localhost");
  } catch {
    return null;
  }
}

export default async function handler(req, res) {
  try {
    if (!(await requireBeta(req, res))) return;
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      res.status(405).json({ error: "Method not allowed" });
      return;
    }

    const url = requestUrl(req);
    if (!url) {
      res.status(400).json({ error: "That request URL is not valid." });
      return;
    }

    const filters = {};
    const symbol = url.searchParams.get("symbol");
    if (symbol && symbol.trim()) filters.symbol_key = `eq.${symbolKey(symbol)}`;

    const scanId = url.searchParams.get("scan_id");
    if (scanId) {
      if (!isUuid(scanId)) {
        res.status(400).json({ error: "That scan id is not valid." });
        return;
      }
      filters.scan_id = `eq.${scanId}`;
    }

    const estimateRef = url.searchParams.get("estimate_ref");
    if (estimateRef && estimateRef.trim()) {
      filters.estimate_ref = `eq.${estimateRef.trim().slice(0, 40)}`;
    }

    const result = await readVesh("scan_symbol_counts", {
      filters,
      order: "symbol_key.asc",
      limit: 1000,
    });
    if (!result.ok && isMissingSymbolCountTable(result)) {
      res.status(200).json({ data: [], totals: [], migration: SYMBOL_COUNTS_MIGRATION });
      return;
    }
    if (!result.ok) {
      sendResult(res, result, { data: [], totals: [] });
      return;
    }
    const data = Array.isArray(result.data) ? result.data : [];
    res.status(200).json({ data, totals: totalsBySymbol(data) });
  } catch (error) {
    console.error("[ElectraScan] symbol counts failed", error && error.message);
    if (res.headersSent || res.writableEnded) return;
    res.status(500).json({ error: "Symbol counts could not be loaded." });
  }
}
