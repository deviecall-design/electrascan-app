import { describe, expect, it, vi } from "vitest";
import { planObjectPath, PLAN_MAX_BYTES } from "../api/_lib/planFiles.js";
import { VESH_TENANT_ID } from "../api/_lib/veshAdmin.js";

const SCAN = "1646fd75-7a80-4d50-aee0-8bf35243784b";

describe("plan object path", () => {
  it("keeps the file inside the tenant folder", () => {
    expect(planObjectPath(VESH_TENANT_ID, SCAN, "Level 1.pdf")).toBe(`${VESH_TENANT_ID}/${SCAN}.pdf`);
    expect(planObjectPath(VESH_TENANT_ID, SCAN, "../../other/secret.png")).toBe(`${VESH_TENANT_ID}/${SCAN}.png`);
    expect(planObjectPath("not-a-tenant", SCAN, "plan.pdf")).toBeNull();
    expect(planObjectPath(VESH_TENANT_ID, SCAN, "notes.docx")).toBeNull();
    expect(PLAN_MAX_BYTES).toBe(50 * 1024 * 1024);
  });
});

describe("storePlanFile", () => {
  it("keeps the file for this visit when plan storage is not ready", async () => {
    vi.resetModules();
    vi.doMock("../lib/authMode", () => ({ authIsDisabled: () => true }));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ stored: "unavailable" }), { status: 200 })));
    const { storePlanFile } = await import("../services/planFile");
    const { recallScanFile } = await import("../lib/scanRecord");
    const file = new File(["%PDF"], "kitchen.pdf", { type: "application/pdf" });
    await expect(storePlanFile(SCAN, file)).resolves.toBe("session");
    expect(recallScanFile(SCAN)?.name).toBe("kitchen.pdf");
    vi.unstubAllGlobals();
    vi.doUnmock("../lib/authMode");
  });
});
