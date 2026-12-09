import { describe, expect, it } from "vitest";
import { costFieldValue, parseCostAmount } from "../lib/costAmount";

const sheets = ["other cost", "TLE invoice", "timesheet"] as const;

describe.each(sheets)("cost amount parsing for %s", () => {
  it.each([
    ["$2,000 ex GST", "2000", 2000],
    ["2000", "2000", 2000],
    ["2,000.50", "2000.50", 2000.5],
    ["$48", "48", 48],
    [" $2,000.50 inc GST ", "2000.50", 2000.5],
    ["2000x GST", "2000", 2000],
    ["2000ST", "2000", 2000],
  ])("accepts %j as %s", (typed, plain, value) => {
    expect(costFieldValue(typed)).toBe(plain);
    expect(parseCostAmount(typed)).toBe(value);
    expect(parseCostAmount(costFieldValue(typed))).toBe(value);
  });

  it.each(["", "   ", "abc", "0", "0.00", "-5", "-$5", "$", "ex GST"])("rejects %j", (typed) => {
    expect(parseCostAmount(typed)).toBeNull();
  });

  it("turns a formatted paste into the plain number as it is entered", () => {
    const typed = "$2,000 ex GST";
    for (let i = 1; i <= typed.length; i += 1) {
      const next = costFieldValue(typed.slice(0, i));
      expect(next === "" || /^\d+\.?\d*$/.test(next)).toBe(true);
    }
    expect(costFieldValue(typed)).toBe("2000");
  });
});
