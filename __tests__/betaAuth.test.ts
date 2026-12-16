import { afterEach, describe, expect, it, vi } from "vitest";
import rates from "../api/beta/rates.js";
import scans from "../api/beta/scans.js";
import estimates from "../api/beta/estimates.js";
import records from "../api/beta/records.js";
import materials from "../api/beta/materials.js";
import invites from "../api/beta/invites.js";
import settings from "../api/beta/settings.js";
import plans from "../api/beta/plans.js";
import symbolCounts from "../api/beta/symbol-counts.js";
import supplier from "../api/supplier/index.js";

const saved = {
  AUTH_DISABLED: process.env.AUTH_DISABLED,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
};

function mockRes() {
  return {
    statusCode: 200,
    body: null as unknown,
    setHeader() { return this; },
    status(code: number) { this.statusCode = code; return this; },
    json(body: unknown) { this.body = body; return this; },
  };
}

afterEach(() => {
  process.env.AUTH_DISABLED = saved.AUTH_DISABLED;
  process.env.SUPABASE_SERVICE_ROLE_KEY = saved.SUPABASE_SERVICE_ROLE_KEY;
  vi.unstubAllGlobals();
});

const handlers = [
  ["rates", rates, { method: "GET", url: "/api/beta/rates" }],
  ["scans", scans, { method: "GET", url: "/api/beta/scans" }],
  ["estimates", estimates, { method: "GET", url: "/api/beta/estimates" }],
  ["records", records, { method: "GET", url: "/api/beta/records?kind=costs" }],
  ["materials", materials, { method: "GET", url: "/api/beta/materials" }],
  ["invites", invites, { method: "GET", url: "/api/beta/invites" }],
  ["settings", settings, { method: "GET", url: "/api/beta/settings" }],
  ["plans", plans, { method: "GET", url: "/api/beta/plans?id=11111111-1111-4111-8111-111111111111" }],
  ["symbol counts", symbolCounts, { method: "GET", url: "/api/beta/symbol-counts" }],
  ["supplier link create", supplier, { method: "POST", url: "/api/supplier", body: { token: "a".repeat(32) } }],
] as const;

describe("beta routes reject a signed-out caller", () => {
  it.each(handlers)("%s returns 401 without a session", async (_name, handler, req) => {
    delete process.env.AUTH_DISABLED;
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const res = mockRes();
    await handler({ ...req, headers: {} }, res);
    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: "Sign in is required." });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(JSON.stringify(res.body)).not.toContain("service-role-test");
  });

  it("returns saved rows for a signed-in session without reading tenant_memberships", async () => {
    delete process.env.AUTH_DISABLED;
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(String(url));
      return new Response(JSON.stringify([{ id: "1", code: "GPO", description: "Point" }]), { status: 200 });
    }));
    const res = mockRes();
    await rates({
      method: "GET",
      url: "/api/beta/rates",
      headers: { authorization: "Bearer signed-in-test-token" },
    }, res);
    expect(res.statusCode).toBe(200);
    expect(urls.some(url => url.includes("tenant_memberships"))).toBe(false);
    expect(urls.some(url => url.includes("/auth/v1/user"))).toBe(false);
  });

  it("returns 401 when the session is rejected", async () => {
    delete process.env.AUTH_DISABLED;
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    const res = mockRes();
    await estimates({
      method: "GET",
      url: "/api/beta/estimates",
      headers: { authorization: "Bearer not-a-session" },
    }, res);
    expect(res.statusCode).toBe(401);
    expect(JSON.stringify(res.body)).not.toContain("service-role-test");
  });
});
