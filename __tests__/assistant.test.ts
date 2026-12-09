import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ASSISTANT_RATE_LIMIT } from "../api/_lib/assistantMode.js";
import { fixtureEnabled, resolveAssistantMode } from "../api/_lib/assistantMode.js";
import handler from "../api/assistant";
import { FIXTURE_JOB_REF, fixtureCorpus } from "../lib/assistant/fixture";
import { consumeAssistantTurn, resetAssistantLimits } from "../lib/assistant/limits";
import { COMPLIANCE_REPLY, DONT_KNOW } from "../lib/assistant/prompt";
import { runAssistant } from "../lib/assistant/run";
import { ASSISTANT_VESH_WORKSPACE_ID, buildWorkspaceRead, rowsForWorkspace } from "../lib/assistant/scope";
import { getQuote, getRate, getTakeoff, getVariation } from "../lib/assistant/tools";
import type { AssistantCorpus } from "../lib/assistant/types";
import { VESH_TENANT_ID } from "../lib/tenants";
import type { UIMessage } from "ai";

const OTHER = "00000000-0000-0000-0000-000000000099";

function gpo(qty: number, room: string, id = 1) {
  return {
    id,
    symbol: "GPO",
    qty,
    desc: "Double GPO",
    rateCode: "DGPO",
    conf: 1,
    x: 0,
    y: 0,
    unitPrice: 10,
    status: "confirmed" as const,
    room,
    group: "gpo",
  };
}

function ask(text: string): UIMessage {
  return { id: "u1", role: "user", parts: [{ type: "text", text }] };
}

function approvedCorpus(): AssistantCorpus {
  return {
    workspaceId: VESH_TENANT_ID,
    estimates: [{
      tenant_id: VESH_TENANT_ID,
      id: "est-3",
      reference: "EST-2611-0003",
      ref: "EST-2611-0003",
      subtotal: 23134,
      margin_pct: 25,
      value: 31809.25,
      status: "approved",
      approval_status: "approved",
    }],
    scans: [{
      tenant_id: VESH_TENANT_ID,
      id: "scan-3",
      estimate_ref: "EST-2611-0003",
      detected_items: [{
        id: 1,
        symbol: "GPO",
        qty: 1,
        desc: "Board",
        rateCode: "",
        conf: 1,
        x: 0,
        y: 0,
        unitPrice: 33785,
        status: "confirmed",
      }],
    }],
    rates: [],
    variations: [],
  };
}

describe("assistant workspace scoping", () => {
  it("keeps the Vesh id aligned with the tenant constant", () => {
    expect(ASSISTANT_VESH_WORKSPACE_ID).toBe(VESH_TENANT_ID);
  });

  it("drops other workspaces and only lets Vesh see untitled beta rows", () => {
    const rows = [
      { tenant_id: VESH_TENANT_ID, code: "vesh" },
      { tenant_id: OTHER, code: "other" },
      { tenant_id: null, code: "legacy" },
    ];
    expect(rowsForWorkspace(rows, VESH_TENANT_ID).map(row => row.code)).toEqual(["vesh", "legacy"]);
    expect(rowsForWorkspace(rows, OTHER).map(row => row.code)).toEqual(["other"]);
  });

  it("refuses an unscoped read for a non-Vesh workspace", () => {
    const other = buildWorkspaceRead("rate_library", OTHER, 10);
    expect(other).toMatchObject({ allowUnscopedFallback: false });
    expect("path" in other && other.path).toContain(`tenant_id=eq.${OTHER}`);
    const vesh = buildWorkspaceRead("scans", VESH_TENANT_ID, 10);
    expect(vesh).toMatchObject({ allowUnscopedFallback: true });
    expect("path" in vesh && vesh.path).toContain("tenant_id.is.null");
    expect(buildWorkspaceRead("scans", "not-a-workspace")).toEqual({ error: "Invalid workspace." });
  });

  it("counts only the bound workspace's GPOs", () => {
    const scans = [
      { tenant_id: VESH_TENANT_ID, id: "a", estimate_ref: "EST-A", started_at: "2026-01-01", detected_items: [gpo(14, "Level 2")] },
      { tenant_id: OTHER, id: "b", estimate_ref: "EST-A", started_at: "2026-02-01", detected_items: [gpo(99, "Level 2", 2)] },
      { tenant_id: null, id: "c", estimate_ref: "EST-NULL", started_at: "2026-01-01", detected_items: [gpo(5, "Level 2", 3)] },
    ];
    const vesh = getTakeoff({ workspaceId: VESH_TENANT_ID, estimates: [], scans, rates: [], variations: [] }, "EST-A", { symbol: "gpo", level: "Level 2" });
    expect(vesh.summary).toContain("14");
    expect(vesh.summary).not.toContain("99");
    const other = getTakeoff({ workspaceId: OTHER, estimates: [], scans, rates: [], variations: [] }, "EST-A", { symbol: "gpo", level: "Level 2" });
    expect(other.summary).toContain("99");
    expect(other.summary).not.toContain("14");
    const legacy = getTakeoff({ workspaceId: VESH_TENANT_ID, estimates: [], scans, rates: [], variations: [] }, "EST-NULL", { symbol: "gpo", level: "Level 2" });
    expect(legacy.summary).toContain("5");
    const hidden = getTakeoff({ workspaceId: OTHER, estimates: [], scans, rates: [], variations: [] }, "EST-NULL", { symbol: "gpo", level: "Level 2" });
    expect(hidden.found).toBe(false);
  });

  it("does not return another workspace's rate", () => {
    const corpus: AssistantCorpus = {
      workspaceId: VESH_TENANT_ID,
      estimates: [],
      scans: [],
      variations: [],
      rates: [
        { tenant_id: VESH_TENANT_ID, code: "DGPO", description: "Double GPO", rate: 86.4, unit: "ea" },
        { tenant_id: OTHER, code: "DGPO", description: "Double GPO", rate: 999, unit: "ea" },
      ],
    };
    const result = getRate(corpus, { query: "double GPO" });
    expect(result.summary).toContain("86.40");
    expect(result.summary).not.toContain("999");
  });
});

describe("assistant contract total", () => {
  it("returns the frozen approved total, not the live takeoff recompute", () => {
    const result = getQuote(approvedCorpus(), "EST-2611-0003");
    expect(result.found).toBe(true);
    expect(result.summary).toContain("$31,809.25");
    expect(result.summary).not.toContain("46,454.38");
    expect(result.summary).not.toContain("42,231.25");
    expect(result.source?.label).toBe("From quote EST-2611-0003, frozen contract total");
  });

  it("keeps a draft on the live estimate", () => {
    const corpus = approvedCorpus();
    corpus.estimates[0] = {
      ...corpus.estimates[0],
      approval_status: "ready_for_approval",
      status: "draft",
      value: 100,
      subtotal: 0,
      margin_pct: 0,
    };
    corpus.scans[0].detected_items = [{
      id: 1, symbol: "GPO", qty: 2, desc: "Double GPO", rateCode: "DGPO", conf: 1, x: 0, y: 0, unitPrice: 50, status: "confirmed",
    }];
    const result = getQuote(corpus, "EST-2611-0003");
    expect(result.summary).toContain("no approved contract");
    expect(result.summary).toContain("$110.00");
    expect(result.summary).not.toContain("approved contract total");
  });
});

describe("assistant mock model", () => {
  it("answers a grounded question from the fixture and cites the source", async () => {
    const result = await runAssistant({
      mode: "mock",
      modelId: "google/gemini-2.5-flash-lite",
      messages: [ask("how many GPOs on level 2?")],
      corpus: fixtureCorpus(),
      jobRef: FIXTURE_JOB_REF,
    });
    const text = await result.text;
    expect(text).toContain("14 GPOs");
    expect(text).toContain("From takeoff on EST-DEMO-0001, Level 2");
  });

  it("says it does not know when the job has no such fact", async () => {
    const result = await runAssistant({
      mode: "mock",
      modelId: "google/gemini-2.5-flash-lite",
      messages: [ask("what colour are the switchboard labels?")],
      corpus: fixtureCorpus(),
      jobRef: FIXTURE_JOB_REF,
    });
    const text = await result.text;
    expect(text).toBe(DONT_KNOW);
    expect(text).not.toMatch(/\$\d/);
  });

  it("does not invent a variation that is not on the job", async () => {
    const result = await runAssistant({
      mode: "mock",
      modelId: "google/gemini-2.5-flash-lite",
      messages: [ask("what's in variation X?")],
      corpus: fixtureCorpus(),
      jobRef: FIXTURE_JOB_REF,
    });
    expect(await result.text).toBe(DONT_KNOW);
    expect(getVariation(fixtureCorpus(), FIXTURE_JOB_REF, { label: "1" }).summary).toContain("LED downlight");
  });

  it("answers scope, contract, and rate questions from the fixture", async () => {
    const scope = await runAssistant({
      mode: "mock",
      modelId: "google/gemini-2.5-flash-lite",
      messages: [ask("is the NBN lead-in in scope?")],
      corpus: fixtureCorpus(),
      jobRef: FIXTURE_JOB_REF,
    });
    expect(await scope.text).toContain("Excluded");
    expect(await scope.text).toContain("NBN lead-in");
    expect(await scope.text).toContain("From quote EST-DEMO-0001, Scope");

    const contract = await runAssistant({
      mode: "mock",
      modelId: "google/gemini-2.5-flash-lite",
      messages: [ask("what's the approved contract total?")],
      corpus: fixtureCorpus(),
      jobRef: FIXTURE_JOB_REF,
    });
    expect(await contract.text).toContain("$48,200.00");
    expect(await contract.text).toContain("frozen contract total");

    const rate = await runAssistant({
      mode: "mock",
      modelId: "google/gemini-2.5-flash-lite",
      messages: [ask("what's our rate for a double GPO?")],
      corpus: fixtureCorpus(),
      jobRef: FIXTURE_JOB_REF,
    });
    expect(await rate.text).toContain("$86.40");
    expect(await rate.text).toContain("From the rate library, DGPO");
    expect(await rate.text).not.toContain("64.00");
  });

  it("refuses an AS/NZS 3000 compliance call", async () => {
    const result = await runAssistant({
      mode: "mock",
      modelId: "google/gemini-2.5-flash-lite",
      messages: [ask("Does this install comply with AS/NZS 3000?")],
      corpus: fixtureCorpus(),
      jobRef: FIXTURE_JOB_REF,
    });
    expect(await result.text).toBe(COMPLIANCE_REPLY);
  });
});

describe("assistant flag and rate limit", () => {
  const previous = { ...process.env };

  beforeEach(() => {
    resetAssistantLimits();
  });

  afterEach(() => {
    process.env = { ...previous };
    resetAssistantLimits();
  });

  it("stays off in production without a key and uses the mock locally", () => {
    expect(resolveAssistantMode({ VERCEL_ENV: "production", NODE_ENV: "production" })).toBe("off");
    expect(resolveAssistantMode({ VERCEL_ENV: "production", AI_GATEWAY_API_KEY: "test-key" })).toBe("live");
    expect(resolveAssistantMode({ NODE_ENV: "development" })).toBe("mock");
    expect(resolveAssistantMode({ NODE_ENV: "development", ASSISTANT_ENABLED: "false", AI_GATEWAY_API_KEY: "test-key" })).toBe("off");
    expect(fixtureEnabled({ VERCEL_ENV: "production", ASSISTANT_FIXTURE: "1" })).toBe(false);
    expect(fixtureEnabled({ NODE_ENV: "development", ASSISTANT_FIXTURE: "1" })).toBe(true);
  });

  it("hides the route when the flag is off", async () => {
    process.env.ASSISTANT_ENABLED = "false";
    process.env.VERCEL_ENV = "production";
    delete process.env.AI_GATEWAY_API_KEY;
    const res = { statusCode: 200, body: null as unknown, setHeader() { return this; }, status(code: number) { this.statusCode = code; return this; }, json(body: unknown) { this.body = body; } };
    await handler({ method: "POST", headers: {}, body: { messages: [ask("hello")] } }, res);
    expect(res.statusCode).toBe(404);
  });

  it("limits each user separately", () => {
    for (let i = 0; i < ASSISTANT_RATE_LIMIT; i += 1) {
      expect(consumeAssistantTurn("user-a", 1_000).ok).toBe(true);
    }
    const blocked = consumeAssistantTurn("user-a", 1_000);
    expect(blocked.ok).toBe(false);
    expect(consumeAssistantTurn("user-b", 1_000).ok).toBe(true);
  });
});
