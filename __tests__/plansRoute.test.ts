import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import plans from "../api/beta/plans.js";
import { missingColumn } from "../api/_lib/veshAdmin.js";
import { resetRateLimits } from "../api/_lib/rateLimit.js";
import { VESH_TENANT_ID } from "../api/_lib/veshAdmin.js";

const SCAN = "1646fd75-7a80-4d50-aee0-8bf35243784b";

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
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  delete process.env.AUTH_DISABLED;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
  resetRateLimits();
});

afterEach(() => {
  resetRateLimits();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("missing column detection", () => {
  it("treats a PostgREST schema-cache miss as a missing column", () => {
    expect(missingColumn({
      status: 400,
      error: "Could not find the 'plan_storage_path' column of 'scans' in the schema cache",
      bodyText: "",
      data: { code: "PGRST204" },
    }, "plan_storage_path")).toBe(true);
    expect(missingColumn({
      status: 400,
      error: "Could not find the 'display_label' column of 'estimates' in the schema cache",
      bodyText: "",
    }, "display_label")).toBe(true);
  });
});

describe("beta plans route", () => {
  it("signs an upload into the Vesh tenant folder and nowhere else", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const href = String(url);
      if (href.includes("/rest/v1/scans")) {
        return jsonResponse(200, [{ id: SCAN, file_name: "level-1.pdf", tenant_id: VESH_TENANT_ID }]);
      }
      if (href.includes("/object/upload/sign/")) {
        expect(href).toContain(`${VESH_TENANT_ID}/${SCAN}.pdf`);
        expect(href).not.toContain("service-role-test");
        return jsonResponse(200, { url: `/object/upload/sign/plan-files/${VESH_TENANT_ID}/${SCAN}.pdf?token=upload-token` });
      }
      return jsonResponse(500, { message: "unexpected" });
    });
    vi.stubGlobal("fetch", fetchMock);
    const res = mockRes();
    await plans({
      method: "POST",
      headers: { authorization: "Bearer signed-in-test-token", "x-real-ip": "203.0.113.20", "content-type": "application/json" },
      url: `/api/beta/plans?id=${SCAN}`,
      body: { fileName: "level-1.pdf", byteLength: 1200 },
    }, res);
    expect(res.statusCode).toBe(200);
    const body = res.body as { signedUrl?: string; path?: string; stored?: string };
    expect(body.stored).toBe("signed");
    expect(body.path).toBe(`${VESH_TENANT_ID}/${SCAN}.pdf`);
    expect(body.signedUrl).toContain("upload-token");
    expect(JSON.stringify(body)).not.toContain("service-role-test");
  });

  it("says storage is unavailable when the bucket migration is not applied", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).includes("/rest/v1/scans")) {
        return jsonResponse(200, [{ id: SCAN, file_name: "level-1.pdf" }]);
      }
      return jsonResponse(404, { message: "Bucket not found" });
    }));
    const res = mockRes();
    await plans({
      method: "POST",
      headers: { authorization: "Bearer signed-in-test-token", "x-real-ip": "203.0.113.21", "content-type": "application/json" },
      url: `/api/beta/plans?id=${SCAN}`,
      body: { fileName: "level-1.pdf", byteLength: 10 },
    }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ stored: "unavailable" });
  });

  it("records the object even when plan_storage_path is not in the schema yet", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const href = String(url);
      if (href.includes("/rest/v1/scans") && (!init?.method || init.method === "GET")) {
        return jsonResponse(200, [{ id: SCAN, file_name: "level-1.pdf" }]);
      }
      return jsonResponse(400, {
        code: "PGRST204",
        message: "Could not find the 'plan_storage_path' column of 'scans' in the schema cache",
      });
    }));
    const res = mockRes();
    await plans({
      method: "POST",
      headers: { authorization: "Bearer signed-in-test-token", "x-real-ip": "203.0.113.22", "content-type": "application/json" },
      url: `/api/beta/plans?id=${SCAN}`,
      body: { commit: true, fileName: "level-1.pdf" },
    }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ stored: "object", path: `${VESH_TENANT_ID}/${SCAN}.pdf` });
  });

  it("reloads a stored plan with a signed download url", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const href = String(url);
      if (href.includes("/rest/v1/scans")) {
        return jsonResponse(200, [{ id: SCAN, file_name: "level-1.pdf", plan_storage_path: `${VESH_TENANT_ID}/${SCAN}.pdf` }]);
      }
      if (href.includes("/object/list/")) {
        return jsonResponse(200, [{ name: `${SCAN}.pdf` }]);
      }
      if (init?.method === "POST" && href.includes("/object/sign/")) {
        return jsonResponse(200, { signedURL: `/object/sign/plan-files/${VESH_TENANT_ID}/${SCAN}.pdf?token=download-token` });
      }
      return jsonResponse(500, { message: "unexpected" });
    }));
    const res = mockRes();
    await plans({
      method: "GET",
      headers: { authorization: "Bearer signed-in-test-token", "x-real-ip": "203.0.113.23" },
      url: `/api/beta/plans?id=${SCAN}`,
    }, res);
    expect(res.statusCode).toBe(200);
    const body = res.body as { url: string; fileName: string; contentType: string };
    expect(body.fileName).toBe("level-1.pdf");
    expect(body.contentType).toBe("application/pdf");
    expect(body.url).toContain("download-token");
    expect(body.url).toContain(VESH_TENANT_ID);
  });

  it("rejects a plan over 50 MB before touching storage", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const res = mockRes();
    await plans({
      method: "POST",
      headers: { authorization: "Bearer signed-in-test-token", "x-real-ip": "203.0.113.24", "content-type": "application/json" },
      url: `/api/beta/plans?id=${SCAN}`,
      body: { fileName: "level-1.pdf", byteLength: 50 * 1024 * 1024 + 1 },
    }, res);
    expect(res.statusCode).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
