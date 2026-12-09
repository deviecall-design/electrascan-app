import { describe, expect, it } from "vitest";
import { paymentSchedule } from "../lib/burndown";
import { estimateTotal, quoteContract } from "../lib/estimateTotal";
import { roundCents } from "../lib/quoteTotals";
import { savedContract } from "../lib/savedContract";

/** EST-2611-0003 as stored, plus takeoff lines that recompute a higher total. */
const EST_2611_0003 = {
  items: [{ qty: 1, unitPrice: 33785, status: "confirmed" }],
  subtotal: 23134,
  marginPct: 25,
  value: 31809.25,
};

describe("EST-2611-0003 saved contract", () => {
  it("totals $31,809.25 through the burndown baseline and the milestone claims", () => {
    const recomputed = estimateTotal(EST_2611_0003);
    expect(recomputed.contractExGst).toBe(42231.25);
    expect(recomputed.incGst).toBe(46454.38);

    const contract = savedContract(EST_2611_0003);
    expect(contract.basis).toBe("saved");
    expect(contract.incGst).toBe(31809.25);
    expect(contract.exGst).toBe(28917.5);
    expect(roundCents(contract.exGst * 1.1)).toBe(31809.25);

    const claims = paymentSchedule(contract.incGst);
    expect(claims.map(row => row.pct)).toEqual([10, 20, 25, 25, 15, 5]);
    expect(roundCents(claims.reduce((sum, row) => sum + row.amount, 0))).toBe(31809.25);
    expect(claims[0].id).toBe("deposit");
    expect(claims[0].pct).toBe(10);
    expect(claims[0].amount).toBe(roundCents(31809.25 * 0.1));

    const burndownClaims = paymentSchedule(contract.exGst);
    expect(burndownClaims.map(row => row.pct)).toEqual([10, 20, 25, 25, 15, 5]);
    expect(roundCents(burndownClaims.reduce((sum, row) => sum + row.amount, 0))).toBe(contract.exGst);
    expect(roundCents(contract.exGst * 1.1)).toBe(31809.25);
  });

  it("falls back to the live estimate when nothing has been saved", () => {
    const contract = savedContract({
      items: [{ qty: 10, unitPrice: 100, status: "confirmed" }],
      subtotal: 1000,
      marginPct: 25,
    });
    expect(contract.basis).toBe("estimated");
    expect(contract.exGst).toBe(1250);
    expect(contract.incGst).toBe(1375);
  });

  it("uses the stored GST-inclusive value when it disagrees with the frozen subtotal", () => {
    const items = [{ qty: 1, unitPrice: 33785, status: "confirmed" }];
    const saved = savedContract({
      items,
      subtotal: 23134,
      marginPct: 25,
      value: 30000,
      locked: true,
    });
    const frozen = quoteContract(
      { approval_status: "approved", status: "approved", subtotal: 23134, margin_pct: 25, value: 30000 },
      items,
    );
    expect(saved.basis).toBe("saved");
    expect(saved.incGst).toBe(30000);
    expect(frozen.incGst).toBe(saved.incGst);
    expect(frozen.contractExGst).toBe(saved.exGst);
    expect(frozen.basis).toBe("stored");
  });

  it("freezes a locked quote with no stored value on the saved subtotal", () => {
    const saved = savedContract({
      items: [{ qty: 1, unitPrice: 33785, status: "confirmed" }],
      subtotal: 23134,
      marginPct: 25,
      locked: true,
    });
    expect(saved.basis).toBe("estimated");
    expect(saved.incGst).toBe(31809.25);
    expect(saved.exGst).toBe(28917.5);
  });
});
