import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import scans from "../api/beta/scans.js";
import symbolCountsRoute from "../api/beta/symbol-counts.js";
import { resetRateLimits } from "../api/_lib/rateLimit.js";
import { VESH_TENANT_ID } from "../api/_lib/veshAdmin.js";
import {
  rowsFromDetectedItems,
  totalsBySymbol,
  SYMBOL_COUNTS_MIGRATION,
} from "../lib/scanSymbolCounts.ts";
import {
  clearSymbolReferenceCache,
  persistSymbolCounts,
  recordLegendLibraryWrite,
} from "../lib/symbolReferenceCache.ts";

const LEGEND_GPO = "11111111-1111-4111-8111-111111111111";
const LEGEND_DL = "22222222-2222-4222-8222-222222222222";
const SCAN_A = "33333333-3333-4333-8333-333333333333";
const SCAN_B = "44444444-4444-4444-8444-444444444444";
const TENANT = "55555555-5555-4555-8555-555555555555";

const savedEnv = {
  AUTH_DISABLED: process.env.AUTH_DISABLED,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
};

function mockRes() {
  const headers: Record<string, string> = {};
  return {
    statusCode: 200,
    body: null as unknown,
    headersSent: false,
    writableEnded: false,
    setHeader(name: string, value: string) { headers[name] = value; return this; },
    status(code: number) { this.statusCode = code; return this; },
    json(body: unknown) { this.body = body; this.headersSent = true; return this; },
  };
}

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function item(partial: Record<string, unknown>) {
  return {
    id: 1,
    symbol: "GPO",
    qty: 1,
    desc: "Double GPO",
    rateCode: "GPO",
    conf: 0.9,
    x: 10,
    y: 20,
    status: "ai",
    category: "Power",
    ...partial,
  };
}

beforeEach(() => {
  delete process.env.AUTH_DISABLED;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
  resetRateLimits();
  clearSymbolReferenceCache();
});

afterEach(() => {
  process.env.AUTH_DISABLED = savedEnv.AUTH_DISABLED;
  process.env.SUPABASE_SERVICE_ROLE_KEY = savedEnv.SUPABASE_SERVICE_ROLE_KEY;
  resetRateLimits();
  clearSymbolReferenceCache();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("scan symbol count rows", () => {
  const legend = [
    { id: LEGEND_GPO, symbolKey: "gpo", name: "Double GPO", category: "Power" },
    { id: LEGEND_DL, symbolKey: "dl", name: "LED downlight", category: "Lighting" },
  ];

  it("dedupes detected items into one row per symbol", () => {
    const rows = rowsFromDetectedItems({
      tenantId: TENANT,
      scanId: SCAN_A,
      estimateRef: "EST-FICTION-1",
      drawingFile: "level-1.pdf",
      legend,
      detectedItems: [
        item({ id: 1, symbol: "GPO", qty: 4, status: "confirmed", conf: 0.92 }),
        item({ id: 2, symbol: "gpo", qty: 2, status: "ai", conf: 0.4 }),
        item({ id: 3, symbol: "DL", desc: "LED downlight", qty: 8, status: "rejected", conf: 0.2, category: "Lighting" }),
        item({ id: 4, symbol: "DL", desc: "LED downlight", qty: 3, status: "added", conf: 1, category: "Lighting" }),
        item({ id: 5, symbol: "SM", desc: "Smoke alarm", qty: 2, status: "rejected", conf: 0.3, category: "Safety" }),
      ],
    });

    expect(rows.map(row => row.symbol_key)).toEqual(["dl", "gpo", "sm"]);
    expect(rows[1]).toMatchObject({
      tenant_id: TENANT,
      scan_id: SCAN_A,
      estimate_ref: "EST-FICTION-1",
      drawing_file: "level-1.pdf",
      symbol_key: "gpo",
      symbol_name: "Double GPO",
      category: "Power",
      legend_id: LEGEND_GPO,
      detected_count: 6,
      confirmed_count: 4,
      status: "confirmed",
      confidence: 0.66,
    });
    expect(rows[0]).toMatchObject({
      symbol_key: "dl",
      detected_count: 3,
      confirmed_count: 3,
      status: "confirmed",
      legend_id: LEGEND_DL,
      confidence: 0.6,
    });
    expect(rows[2]).toMatchObject({
      symbol_key: "sm",
      symbol_name: "Smoke alarm",
      detected_count: 0,
      confirmed_count: 0,
      status: "rejected",
      legend_id: null,
    });
    expect(JSON.stringify(rows)).not.toMatch(/unitPrice|gst|materialUnit/i);
  });

  it("leaves confirmed_count empty until someone reviews the symbol", () => {
    const [row] = rowsFromDetectedItems({
      tenantId: TENANT,
      scanId: SCAN_A,
      detectedItems: [item({ qty: 5, status: "ai", conf: 0.8 })],
    });
    expect(row).toMatchObject({ detected_count: 5, confirmed_count: null, status: "detected" });
  });

  it("sums a symbol across jobs", () => {
    const totals = totalsBySymbol([
      { symbol_key: "gpo", symbol_name: "Double GPO", category: "Power", detected_count: 4, confirmed_count: 4, scan_id: SCAN_A, estimate_ref: "EST-FICTION-1", tenant_id: TENANT, drawing_file: "a.pdf", legend_id: null, status: "confirmed", confidence: 0.9 },
      { symbol_key: "gpo", symbol_name: "Double GPO", category: "Power", detected_count: 6, confirmed_count: 2, scan_id: SCAN_B, estimate_ref: "EST-FICTION-2", tenant_id: TENANT, drawing_file: "b.pdf", legend_id: null, status: "confirmed", confidence: 0.8 },
      { symbol_key: "dl", symbol_name: "LED downlight", category: "Lighting", detected_count: 10, confirmed_count: null, scan_id: SCAN_B, estimate_ref: "EST-FICTION-2", tenant_id: TENANT, drawing_file: "b.pdf", legend_id: null, status: "detected", confidence: 0.7 },
    ]);
    expect(totals).toEqual([
      { symbol_key: "dl", symbol_name: "LED downlight", category: "Lighting", detected_count: 10, confirmed_count: null, scans: 1, jobs: 1 },
      { symbol_key: "gpo", symbol_name: "Double GPO", category: "Power", detected_count: 10, confirmed_count: 6, scans: 2, jobs: 2 },
    ]);
  });
});

describe("symbol reference cache", () => {
  function plan(index: number) {
    return {
      tenantId: TENANT,
      scanId: `66666666-6666-4666-8666-${String(index).padStart(12, "0")}`,
      estimateRef: `EST-FICTION-${index + 1}`,
      drawingFile: `level-${index + 1}.pdf`,
      detectedItems: [item({ qty: index + 1, symbol: "GPO" })],
    };
  }

  it("reads the legend once across 10 plan uploads", async () => {
    let calls = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    const writes: unknown[][] = [];
    const uploads = Array.from({ length: 10 }, (_, index) => persistSymbolCounts({
      ...plan(index),
      loadLegend: async () => {
        calls += 1;
        await gate;
        return [{ id: LEGEND_GPO, symbol: "GPO", description: "Double GPO", category: "Power" }];
      },
      writeRows: async rows => {
        writes.push(rows);
        return { ok: true };
      },
    }));

    await Promise.resolve();
    expect(calls).toBe(1);
    release();
    const results = await Promise.all(uploads);

    expect(calls).toBe(1);
    expect(writes).toHaveLength(10);
    expect(writes.every(rows => rows.length === 1 && rows[0].legend_id === LEGEND_GPO)).toBe(true);
    expect(results.every(result => result.stored)).toBe(true);
  });

  it("loads again after a legend write and after the short TTL", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
    let calls = 0;
    const run = () => persistSymbolCounts({
      ...plan(0),
      loadLegend: async () => {
        calls += 1;
        return [{ id: LEGEND_GPO, symbol: "GPO", description: "Double GPO", category: "Power" }];
      },
      writeRows: async () => ({ ok: true }),
    });

    await run();
    await run();
    expect(calls).toBe(1);
    recordLegendLibraryWrite(TENANT);
    await run();
    expect(calls).toBe(2);
    vi.setSystemTime(new Date("2026-12-16T12:01:01Z"));
    await run();
    expect(calls).toBe(3);
  });

  it("keeps going when scan_symbol_counts is not migrated yet", async () => {
    const missing = await persistSymbolCounts({
      ...plan(0),
      loadLegend: async () => [],
      writeRows: async () => ({ ok: false, missingTable: true, error: "Could not find the table public.scan_symbol_counts in the schema cache" }),
    });
    expect(missing).toMatchObject({ ok: true, stored: false, pendingMigration: true });
    expect(missing.rows).toHaveLength(1);

    const thrown = await persistSymbolCounts({
      ...plan(1),
      loadLegend: async () => {
        throw new Error("PGRST205 Could not find the table");
      },
      writeRows: async () => {
        throw new Error("PGRST205 Could not find the table public.scan_symbol_counts");
      },
    });
    expect(thrown.ok).toBe(true);
    expect(thrown.stored).toBe(false);
    expect(thrown.pendingMigration).toBe(true);
  });
});

describe("symbol count migration", () => {
  it("is tenant scoped and idempotent", () => {
    const sql = readFileSync(path.resolve(process.cwd(), "supabase/migrations", SYMBOL_COUNTS_MIGRATION), "utf8");
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.scan_symbol_counts/);
    expect(sql).toMatch(/scan_id uuid NOT NULL REFERENCES public\.scans\(id\) ON DELETE CASCADE/i);
    expect(sql).toMatch(/legend_id uuid REFERENCES public\.legend_library\(id\) ON DELETE SET NULL/i);
    expect(sql).toMatch(/UNIQUE \(scan_id, symbol_key\)/);
    expect(sql).toMatch(/\(tenant_id, symbol_key\)/);
    expect(sql).toMatch(/\(tenant_id, scan_id\)/);
    expect(sql).toMatch(/\(tenant_id, estimate_ref\)/);
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/public\.get_tenant_id\(\)/);
    expect(sql).not.toMatch(/tenant_id IS NULL/);
    expect(sql).toMatch(/status IN \('detected', 'confirmed', 'rejected'\)/);
  });
});

describe("GET /api/beta/symbol-counts", () => {
  it("returns 401 when signed out and does not read the database", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const res = mockRes();
    await symbolCountsRoute({
      method: "GET",
      headers: {},
      url: "/api/beta/symbol-counts?symbol=gpo",
    }, res);
    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: "Sign in is required." });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns filtered rows and per-symbol totals for a signed-in session", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(String(url));
      return jsonResponse(200, [
        { symbol_key: "gpo", symbol_name: "Double GPO", category: "Power", detected_count: 4, confirmed_count: 4, scan_id: SCAN_A, estimate_ref: "EST-FICTION-1" },
        { symbol_key: "gpo", symbol_name: "Double GPO", category: "Power", detected_count: 6, confirmed_count: 2, scan_id: SCAN_B, estimate_ref: "EST-FICTION-2" },
      ]);
    }));
    const res = mockRes();
    await symbolCountsRoute({
      method: "GET",
      headers: { authorization: "Bearer signed-in-test-token" },
      url: `/api/beta/symbol-counts?symbol=GPO&scan_id=${SCAN_A}&estimate_ref=EST-FICTION-1`,
    }, res);

    expect(res.statusCode).toBe(200);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain("scan_symbol_counts");
    expect(urls[0]).toContain("symbol_key=eq.gpo");
    expect(urls[0]).toContain(`scan_id=eq.${SCAN_A}`);
    expect(urls[0]).toContain("estimate_ref=eq.EST-FICTION-1");
    expect(urls[0]).toContain(VESH_TENANT_ID);
    const body = res.body as { data: unknown[]; totals: Array<{ symbol_key: string; detected_count: number; jobs: number }> };
    expect(body.data).toHaveLength(2);
    expect(body.totals).toEqual([
      expect.objectContaining({ symbol_key: "gpo", detected_count: 10, confirmed_count: 6, scans: 2, jobs: 2 }),
    ]);
    expect(JSON.stringify(res.body)).not.toContain("service-role-test");
  });

  it("returns an empty list when the table is not migrated yet", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(404, {
      code: "PGRST205",
      message: "Could not find the table 'public.scan_symbol_counts' in the schema cache",
    })));
    const res = mockRes();
    await symbolCountsRoute({
      method: "GET",
      headers: { authorization: "Bearer signed-in-test-token" },
      url: "/api/beta/symbol-counts",
    }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ data: [], totals: [], migration: SYMBOL_COUNTS_MIGRATION });
  });

  it("rejects a scan id that is not a uuid", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const res = mockRes();
    await symbolCountsRoute({
      method: "GET",
      headers: { authorization: "Bearer signed-in-test-token" },
      url: "/api/beta/symbol-counts?scan_id=not-a-scan",
    }, res);
    expect(res.statusCode).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("scan save writes symbol counts in one batch", () => {
  function detectedItems() {
    return [
      item({ id: 1, symbol: "GPO", qty: 4, status: "confirmed", conf: 0.9 }),
      item({ id: 2, symbol: "gpo", qty: 2, status: "ai", conf: 0.5 }),
      item({ id: 3, symbol: "DL", desc: "LED downlight", qty: 3, status: "added", conf: 1, category: "Lighting" }),
    ];
  }

  it("upserts once per plan and reads the legend once for two plans", async () => {
    const symbolBodies: unknown[] = [];
    let legendCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const href = String(url);
      if (href.includes("scan_symbol_counts")) {
        symbolBodies.push(JSON.parse(String(init?.body || "[]")));
        return jsonResponse(201, []);
      }
      if (href.includes("legend_library")) {
        legendCalls += 1;
        return jsonResponse(200, [
          { id: LEGEND_GPO, symbol: "GPO", description: "Double GPO", category: "Power" },
          { id: LEGEND_DL, symbol: "DL", description: "LED downlight", category: "Lighting" },
        ]);
      }
      const posted = JSON.parse(String(init?.body || "{}"));
      return jsonResponse(201, [{
        id: posted.file_name === "level-2.pdf" ? SCAN_B : SCAN_A,
        file_name: posted.file_name,
        tenant_id: VESH_TENANT_ID,
        estimate_ref: "EST-FICTION-1",
      }]);
    }));

    const headers = {
      authorization: "Bearer signed-in-test-token",
      "content-type": "application/json",
      "x-real-ip": "203.0.113.40",
    };
    const first = mockRes();
    await scans({
      method: "POST",
      headers,
      url: "/api/beta/scans",
      body: { file_name: "level-1.pdf", detected_items: detectedItems() },
    }, first);
    const second = mockRes();
    await scans({
      method: "POST",
      headers,
      url: "/api/beta/scans",
      body: { file_name: "level-2.pdf", detected_items: [item({ qty: 1 })] },
    }, second);

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(legendCalls).toBe(1);
    expect(symbolBodies).toHaveLength(2);
    const firstBatch = symbolBodies[0] as Array<Record<string, unknown>>;
    expect(firstBatch).toHaveLength(2);
    expect(firstBatch.map(row => row.symbol_key)).toEqual(["dl", "gpo"]);
    expect(firstBatch[1]).toMatchObject({
      scan_id: SCAN_A,
      symbol_key: "gpo",
      detected_count: 6,
      confirmed_count: 4,
      legend_id: LEGEND_GPO,
      tenant_id: VESH_TENANT_ID,
    });
    expect(JSON.stringify(symbolBodies)).not.toContain("service-role-test");
    expect(JSON.stringify(symbolBodies)).not.toMatch(/unitPrice|gst/i);
  });

  it("still saves the scan when the counts table does not exist", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const href = String(url);
      urls.push(href);
      if (href.includes("scan_symbol_counts")) {
        return jsonResponse(404, {
          code: "PGRST205",
          message: "Could not find the table 'public.scan_symbol_counts' in the schema cache",
        });
      }
      if (href.includes("legend_library")) return jsonResponse(200, []);
      return jsonResponse(201, [{ id: SCAN_A, file_name: "level-1.pdf", tenant_id: VESH_TENANT_ID }]);
    }));
    const res = mockRes();
    await scans({
      method: "POST",
      headers: { authorization: "Bearer signed-in-test-token", "content-type": "application/json", "x-real-ip": "203.0.113.41" },
      url: "/api/beta/scans",
      body: { file_name: "level-1.pdf", detected_items: [item({ qty: 2 })] },
    }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ data: { id: SCAN_A, file_name: "level-1.pdf", tenant_id: VESH_TENANT_ID } });
    expect(urls.some(url => url.includes("scan_symbol_counts"))).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain("service-role-test");
  });
});
