import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import invites from "../api/beta/invites.js";
import { resetRateLimits } from "../api/_lib/rateLimit.js";

function mockRes() {
  return {
    statusCode: 200,
    body: null as unknown,
    headersSent: false,
    writableEnded: false,
    setHeader() { return this; },
    status(code: number) { this.statusCode = code; return this; },
    json(body: unknown) { this.body = body; this.headersSent = true; return this; },
  };
}

beforeEach(() => {
  delete process.env.AUTH_DISABLED;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
  resetRateLimits();
});

afterEach(() => {
  resetRateLimits();
  vi.unstubAllGlobals();
});

describe("beta invites", () => {
  it("explains that invites are unavailable until the migration is applied", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      code: "PGRST205",
      message: "Could not find the table 'public.tenant_invites' in the schema cache",
    }), { status: 404 })));
    const res = mockRes();
    await invites({ method: "GET", url: "/api/beta/invites", headers: { authorization: "Bearer signed-in-test-token" } }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ data: [], stored: "unavailable" });
  });

  it("rejects an email that is not an address", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const res = mockRes();
    await invites({
      method: "POST",
      url: "/api/beta/invites",
      headers: { authorization: "Bearer signed-in-test-token" },
      body: { email: "not-an-email", role: "director" },
    }, res);
    expect(res.statusCode).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
