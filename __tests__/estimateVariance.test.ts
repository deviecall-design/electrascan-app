import { describe, expect, it } from "vitest";
import { estimateVariance, LINE_COST_NOTE, QUOTE_SUBTOTAL_NOTE, revisionLine, revisionReference } from "../lib/estimateVariance";
import { roundCents } from "../lib/quoteTotals";
import { variationFlow } from "../lib/variationFlow";

describe("estimate variance", () => {
  const originalLines = [
    { description: "Double GPO", qty: 4, unitPrice: 110, materialUnit: 85, labourUnit: 25 },
    { description: "Recessed downlight", qty: 12, unitPrice: 67, materialUnit: 42, labourUnit: 25 },
  ];
  const nextLines = [
    { description: "Double GPO", qty: 8, unitPrice: 110, materialUnit: 85, labourUnit: 25 },
    { description: "Smoke alarm", qty: 6, unitPrice: 80, materialUnit: 55, labourUnit: 25 },
  ];

  it("lists added, removed and changed quantities and keeps the saved contract", () => {
    const variance = estimateVariance({
      originalRef: "EST-2612-0101",
      originalLines,
      nextLines,
      originalEstimate: { value: 1710.5, subtotal: 1244, margin_pct: 25, approval_status: "approved", status: "approved" },
      nextEstimate: { value: 1870, subtotal: 1360, margin_pct: 25, approval_status: "ready_for_approval", status: "draft" },
    });
    expect(variance.originalRef).toBe("EST-2612-0101");
    expect(variance.added).toBe(1);
    expect(variance.removed).toBe(1);
    expect(variance.changed).toBe(1);
    const gpo = variance.changes.find(line => line.description === "Double GPO");
    expect(gpo?.prevQty).toBe(4);
    expect(gpo?.newQty).toBe(8);
    expect(gpo?.delta).toBeGreaterThan(0);
    expect(variance.originalExGst).toBe(1555);
    expect(variance.nextExGst).toBe(1700);
    expect(variance.differenceExGst).toBe(145);
    expect(variance.caption).toBe("Saved contract, ex GST.");
    const costExGst = roundCents(variance.changes.reduce((sum, line) => sum + line.delta, 0));
    expect(costExGst).toBe(116);
    expect(roundCents(costExGst * 1.25)).toBe(145);
    expect(LINE_COST_NOTE).toBe("Line changes are at cost; the difference includes margin. All figures ex GST.");
    expect(QUOTE_SUBTOTAL_NOTE).toMatch(/still ex GST/);
    expect(QUOTE_SUBTOTAL_NOTE).toMatch(/Lines on this quote/);
  });

  it("reads the original reference stored on the new estimate", () => {
    const items = [revisionLine("EST-2612-0101"), { description: "Double GPO", qty: 8, unitPrice: 110 }];
    expect(revisionReference(items)).toBe("EST-2612-0101");
  });
});

describe("invoice hidden before approval", () => {
  it("does not offer a client invoice on a return, a draft, or while waiting", () => {
    const states = [
      variationFlow({ versionCount: 2, hasLineChanges: true, quotes: [{ reference: "EST-2612-0002", approval_status: "returned", status: "draft" }] }),
      variationFlow({ versionCount: 2, hasLineChanges: true, quotes: [{ reference: "EST-2612-0002", approval_status: "ready_for_approval", status: "draft" }] }),
      variationFlow({ versionCount: 2, hasLineChanges: true, quotes: [{ reference: "EST-2612-0002", approval_status: "sent_for_signature", status: "sent" }] }),
      variationFlow({ versionCount: 2, hasLineChanges: true }),
    ];
    for (const state of states) {
      const ids = [state.primary?.id, ...state.secondary.map(action => action.id)];
      expect(ids).not.toContain("draft_invoice");
    }
  });
});
