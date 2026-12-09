import { describe, expect, it } from "vitest";
import { contractIsFrozen, estimateTotal, formatGstMoney, quoteContract } from "../lib/estimateTotal";
import { paymentSchedule } from "../lib/burndown";
import { formatAud, roundCents } from "../lib/quoteTotals";

describe("estimateTotal", () => {
  it("uses priced lines and the estimate margin, not a stale saved value", () => {
    const total = estimateTotal({
      items: [{ qty: 1, unitPrice: 33785, status: "confirmed" }],
      subtotal: 23134,
      marginPct: 25,
      value: 31809.25,
    });
    expect(total.basis).toBe("lines");
    expect(total.sellExGst).toBe(33785);
    expect(total.incGst).toBe(46454.38);
    expect(total.contractExGst).toBe(42231.25);
    expect(formatGstMoney(total.incGst, "inc")).toBe("$46,454.38 inc GST");
    expect(formatGstMoney(total.sellExGst, "ex")).toBe("$33,785.00 ex GST");
  });

  it("uses the saved subtotal when there are no priced lines", () => {
    const total = estimateTotal({ subtotal: 23134, marginPct: 25, value: 1 });
    expect(total.basis).toBe("subtotal");
    expect(total.incGst).toBe(31809.25);
  });

  it("freezes an approved contract when takeoff lines have moved", () => {
    const row = {
      approval_status: "approved",
      status: "approved",
      subtotal: 23134,
      margin_pct: 25,
      value: 31809.25,
    };
    expect(contractIsFrozen(row)).toBe(true);
    const total = quoteContract(row, [{ qty: 1, unitPrice: 33785, status: "confirmed" }]);
    expect(total.basis).toBe("subtotal");
    expect(total.incGst).toBe(31809.25);
    expect(total.contractExGst).toBe(28917.5);
    expect(formatAud(total.incGst)).toBe("31,809.25");
    expect(paymentSchedule(total.incGst)[0].amount).toBe(roundCents(31809.25 * 0.1));
  });

  it("freezes a sent quote on the saved inc-GST total", () => {
    const total = quoteContract(
      {
        approval_status: "sent_for_signature",
        status: "sent",
        subtotal: 37210,
        margin_pct: 25,
        value: 51163.75,
      },
      [{ qty: 4, unitPrice: 4000, status: "confirmed" }],
    );
    expect(total.incGst).toBe(51163.75);
    expect(total.contractExGst).toBe(46512.5);
  });

  it("keeps a draft quote on the live lines", () => {
    expect(contractIsFrozen({ approval_status: "ready_for_approval", status: "draft" })).toBe(false);
    const total = quoteContract(
      { approval_status: "ready_for_approval", status: "draft", subtotal: 23134, margin_pct: 25, value: 31809.25 },
      [{ qty: 1, unitPrice: 33785, status: "confirmed" }],
    );
    expect(total.basis).toBe("lines");
    expect(total.incGst).toBe(46454.38);
  });
});
