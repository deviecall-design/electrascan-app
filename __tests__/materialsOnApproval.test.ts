import { afterEach, describe, expect, it, vi } from "vitest";
import { ensureMaterialsRequest } from "../services/materialsRequest";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("materials request on approval", () => {
  it("creates one TLE request and does not create a second", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: "req-1" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const lines = [{ product: "Double GPO", qty: 4, brand: "", unit: "ea", notes: "" }];
    const created = await ensureMaterialsRequest({
      estimateRef: "EST-2611-0003",
      jobName: "Mark Arnesen",
      lines,
    });
    expect(created).toEqual({ ok: true, created: true });
    const post = fetchMock.mock.calls[1];
    const body = JSON.parse(String(post[1].body));
    expect(post[0]).toBe("/api/beta/materials");
    expect(body.supplier_name).toBe("TLE");
    expect(body.lines).toEqual(lines);

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ id: "req-1" }] }), { status: 200 }));
    const again = await ensureMaterialsRequest({
      estimateRef: "EST-2611-0003",
      jobName: "Mark Arnesen",
      lines,
    });
    expect(again).toEqual({ ok: true, created: false });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("leaves the approval standing when the materials table is missing", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: "Apply migration 20261028120000_takeoff_and_materials.sql before saving a materials request.",
      }), { status: 503 })));
    const result = await ensureMaterialsRequest({
      estimateRef: "EST-2611-0003",
      jobName: "Mark Arnesen",
      lines: [{ product: "Cable", qty: 1, brand: "", unit: "ea", notes: "" }],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("migration");
  });
});
