import { describe, expect, it } from "vitest";
import { clientInvoiceTotals, contractExGst, contractGst, formatMoney } from "../lib/money";
import { formatGstMoney, quoteContract, storedContractValue } from "../lib/estimateTotal";

describe("formatMoney", () => {
  it("labels every figure ex GST unless the caller asks for the inc GST total", () => {
    expect(formatMoney(28917.5, { gst: "ex" })).toBe("$28,917.50 ex GST");
    expect(formatMoney(28917.5)).toBe("$28,917.50 ex GST");
    expect(formatMoney(31809.25, { gst: "inc" })).toBe("$31,809.25 inc GST");
    expect(formatMoney(26000, { gst: "ex", compact: true })).toBe("$26k ex GST");
    expect(formatMoney(-12.5, { gst: "ex" })).toBe("−$12.50 ex GST");
  });

  it("matches the older formatter so existing call sites stay in step", () => {
    expect(formatMoney(46454.38, { gst: "inc" })).toBe(formatGstMoney(46454.38, "inc"));
    expect(formatMoney(33785, { gst: "ex" })).toBe(formatGstMoney(33785, "ex"));
  });
});

describe("contractExGst", () => {
  it("derives the EST-2611-0003 ex GST contract from the stored inc GST value", () => {
    expect(contractExGst(31809.25)).toBe(28917.5);
    expect(contractGst(31809.25)).toBe(2891.75);
    expect(contractExGst(31809.25) + contractGst(31809.25)).toBe(31809.25);
    expect(storedContractValue(31809.25)?.exGst).toBe(contractExGst(31809.25));
  });

  it("returns zero when there is no stored contract", () => {
    expect(contractExGst(0)).toBe(0);
    expect(contractExGst(Number.NaN)).toBe(0);
    expect(contractGst(-10)).toBe(0);
  });

  it("agrees with the frozen quote contract", () => {
    const total = quoteContract({
      status: "approved",
      approval_status: "approved",
      value: 31809.25,
      subtotal: 23134,
      margin_pct: 25,
    });
    expect(total.contractExGst).toBe(28917.5);
    expect(contractExGst(total.incGst)).toBe(28917.5);
    expect(total.incGst).toBe(31809.25);
  });
});

describe("clientInvoiceTotals", () => {
  it("builds a tax invoice from an ex GST amount", () => {
    expect(clientInvoiceTotals(28917.5)).toEqual({
      exGst: 28917.5,
      gst: 2891.75,
      incGst: 31809.25,
    });
  });
});
