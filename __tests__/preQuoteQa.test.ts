import { describe, expect, it } from "vitest";
import { DEFAULT_ASSEMBLIES } from "../lib/assemblies";
import { runPreQuoteQa } from "../lib/preQuoteQa";
import type { StoredDetectedItem } from "../lib/scanRecord";

function item(partial: Partial<StoredDetectedItem> & Pick<StoredDetectedItem, "id" | "desc">): StoredDetectedItem {
  return {
    symbol: "EL",
    qty: 1,
    rateCode: "",
    conf: 0.95,
    x: 10,
    y: 12,
    status: "confirmed",
    group: "gpo",
    ...partial,
  };
}

const rates = [
  { code: "GPO-D", description: "Double GPO", rate: 95 },
  { code: "LT-REC", description: "Recessed downlight", rate: 85 },
];

describe("pre-quote QA helper", () => {
  it("flags unconfirmed lines and low-confidence counts", () => {
    const result = runPreQuoteQa([
      item({ id: 1, desc: "Harbour kitchen double GPO", symbol: "GPO", rateCode: "GPO-D", unitPrice: 95, status: "ai", conf: 0.92 }),
      item({ id: 2, desc: "Harbour lounge downlight", symbol: "LT", group: "downlight", rateCode: "LT-REC", unitPrice: 85, status: "confirmed", conf: 0.58 }),
      item({ id: 3, desc: "Harbour hallway smoke alarm", symbol: "SA", group: "smoke", rateCode: "SA-240", unitPrice: 110, status: "confirmed", conf: 0.96 }),
    ], { rates, assemblies: DEFAULT_ASSEMBLIES });

    const check = result.checks.find(row => row.id === "unconfirmed");
    expect(check?.count).toBe(2);
    expect(check?.lines.map(line => line.desc)).toEqual([
      "Harbour kitchen double GPO",
      "Harbour lounge downlight",
    ]);
    expect(check?.lines[0].reasons).toContain("Not confirmed yet");
    expect(check?.lines[1].reasons.some(reason => /Low confidence/.test(reason))).toBe(true);
  });

  it("flags unpriced lines with no rate or assembly match, and zero counts", () => {
    const result = runPreQuoteQa([
      item({
        id: 1,
        desc: "Fictional heated towel rail",
        symbol: "TR",
        group: "other",
        rateCode: "",
        unitPrice: 240,
        status: "confirmed",
      }),
      item({
        id: 2,
        desc: "Fictional garden isolator",
        symbol: "ISO",
        group: "other",
        qty: 0,
        status: "confirmed",
      }),
      item({
        id: 3,
        desc: "Harbour kitchen double GPO",
        symbol: "GPO",
        rateCode: "GPO-D",
        unitPrice: 95,
        status: "confirmed",
      }),
    ], { rates, assemblies: DEFAULT_ASSEMBLIES });

    const check = result.checks.find(row => row.id === "unpriced");
    expect(check?.count).toBe(2);
    expect(check?.lines.map(line => line.reasons[0])).toEqual([
      "Unpriced — no rate or assembly match",
      "Zero count",
    ]);
  });

  it("treats a typed price as priced, matching draft unpriced rules", () => {
    const result = runPreQuoteQa([
      item({
        id: 1,
        desc: "Fictional heated towel rail",
        symbol: "TR",
        group: "other",
        manualPrice: true,
        unitPrice: 180,
        status: "confirmed",
      }),
    ], { rates, assemblies: DEFAULT_ASSEMBLIES });

    expect(result.checks.find(row => row.id === "unpriced")?.count).toBe(0);
  });

  it("flags duplicate lines and ungrouped lines with no assembly", () => {
    const result = runPreQuoteQa([
      item({ id: 1, desc: "Harbour study data point", symbol: "DC", group: "data", rateCode: "DC-CAT6", unitPrice: 120 }),
      item({ id: 2, desc: "Harbour study data point", symbol: "DC", group: "data", rateCode: "DC-CAT6", unitPrice: 120 }),
      item({ id: 3, desc: "Fictional roof cowl", symbol: "EL", group: "", rateCode: "GPO-D", unitPrice: 95 }),
    ], { rates, assemblies: DEFAULT_ASSEMBLIES });

    const check = result.checks.find(row => row.id === "duplicates");
    expect(check?.count).toBe(3);
    expect(check?.lines.filter(line => line.reasons.includes("Duplicate line"))).toHaveLength(2);
    expect(check?.lines.find(line => line.id === 3)?.reasons).toContain("Ungrouped — no assembly or group");
  });

  it("returns all-clear when every live line is confirmed, priced, counted, and grouped", () => {
    const result = runPreQuoteQa([
      item({ id: 1, desc: "Harbour kitchen double GPO", symbol: "GPO", rateCode: "GPO-D", unitPrice: 95, qty: 4, status: "confirmed", conf: 0.96 }),
      item({ id: 2, desc: "Harbour lounge downlight", symbol: "LT", group: "downlight", rateCode: "LT-REC", unitPrice: 85, qty: 6, status: "added", conf: 0.93 }),
      item({ id: 3, desc: "Rejected spare", symbol: "GPO", status: "rejected", qty: 1, conf: 0.2 }),
    ], { rates, assemblies: DEFAULT_ASSEMBLIES });

    expect(result.allClear).toBe(true);
    expect(result.flaggedCount).toBe(0);
    expect(result.checks.every(check => check.count === 0)).toBe(true);
  });
});
