import { describe, expect, it } from "vitest";
import { DEFAULT_ASSEMBLIES } from "../lib/assemblies";
import { confirmTakeoffItem, canApproveMeasuredCounts } from "../lib/countApproval";
import { readDetectedItems } from "../lib/scanRecord";
import { applyMeasuredMatches } from "../lib/symbolMatch/apply";
import { pageToPercent, percentToPage } from "../lib/symbolMatch/geometry";
import { gpoSampleBox, gpoTruth, sampleDrawing, scoreHits } from "../lib/symbolMatch/samplePlan";
import { vectorMatch } from "../lib/symbolMatch/vectorMatch";
import { priceItem } from "../lib/quoteSource";
import { canSendQuote, normaliseTakeoff, verifiedPercent } from "../lib/takeoff";
import { takeoffRundown } from "../lib/takeoffRundown";
import type { LabourRole } from "../lib/labourRates";

const card: LabourRole[] = [{
  id: "lead",
  name: "Lead Electrician",
  rate: 100,
  chargeType: "hourly",
  overtimeMultiplier: null,
  isDefault: true,
}];

describe("measured counts become priced takeoff marks", () => {
  const hits = vectorMatch(sampleDrawing(), gpoSampleBox()).filter(hit => hit.confidence >= 0.65);

  it("maps a sample box back onto the page", () => {
    const box = gpoSampleBox();
    const page = percentToPage(box, 841, 595);
    const back = pageToPercent(page, 841, 595);
    expect(back.x).toBeCloseTo(box.x, 5);
    expect(back.y).toBeCloseTo(box.y, 5);
    expect(scoreHits(hits.map(hit => hit.box), gpoTruth()).recall).toBe(1);
  });

  it("sets quantity from kept marks, prices TLE materials plus the labour card, and stays pending", () => {
    const items = applyMeasuredMatches([], {
      target: { kind: "new", group: "gpo" },
      hits,
      pageIndex: 0,
      rates: [{ code: "GPO-D", description: "Double GPO", rate: 40, labour: 5 }],
    });
    expect(items[0]).toMatchObject({
      symbol: "GPO",
      qty: 12,
      measured: true,
      countApproval: "pending",
      status: "ai",
      rateCode: "GPO-D",
    });
    expect(items[0].marks).toHaveLength(12);
    expect(items[0].marks?.every(mark => mark.source === "match" && mark.box && mark.page === 0)).toBe(true);

    const quote = priceItem(items[0], [], DEFAULT_ASSEMBLIES, 110, [{
      code: "TLE-GPO",
      description: "Double GPO",
      unit: "ea",
      cost: 12.5,
      assemblyId: "gpo-double",
    }], card);
    expect(quote.source).toBe("price-list");
    expect(quote.materialUnit).toBe(12.5);
    expect(quote.labourUnit).toBe(45);
    expect(quote.sellUnit).toBe(57.5);

    const rundown = takeoffRundown(items, [], DEFAULT_ASSEMBLIES, 110, [{
      code: "TLE-GPO",
      description: "Double GPO",
      unit: "ea",
      cost: 12.5,
      assemblyId: "gpo-double",
    }], card);
    expect(rundown.total).toBe(12 * 57.5);

    const priceList = [{
      code: "TLE-GPO",
      description: "Double GPO",
      unit: "ea",
      cost: 12.5,
      assemblyId: "gpo-double",
    }];
    const dropped = normaliseTakeoff([{
      ...items[0],
      marks: items[0].marks?.map((mark, index) => (index === 0 ? { ...mark, rejected: true } : mark)),
    }]);
    expect(dropped[0].qty).toBe(11);
    expect(takeoffRundown(dropped, [], DEFAULT_ASSEMBLIES, 110, priceList, card).total).toBe(11 * 57.5);
    expect(takeoffRundown([{ ...dropped[0], status: "rejected" }], [], DEFAULT_ASSEMBLIES, 110, priceList, card).total).toBe(0);

    expect(verifiedPercent(items)).toBe(0);
    expect(canSendQuote(items, 80)).toBe(false);
    expect(canApproveMeasuredCounts("field")).toBe(false);
    expect(canApproveMeasuredCounts("member")).toBe(false);
    expect(canApproveMeasuredCounts("director")).toBe(true);
    expect(canApproveMeasuredCounts("office_admin")).toBe(true);
    expect(canApproveMeasuredCounts("office admin")).toBe(true);
    expect(canApproveMeasuredCounts("owner")).toBe(true);
    expect(confirmTakeoffItem(items, items[0].id, "field").allowed).toBe(false);
    const approved = confirmTakeoffItem(items, items[0].id, "director");
    expect(approved.allowed).toBe(true);
    expect(approved.items[0].countApproval).toBe("approved");
    expect(verifiedPercent(approved.items)).toBe(100);
    expect(canSendQuote(approved.items, 80)).toBe(true);

    const stored = readDetectedItems(items);
    expect(stored[0].marks?.[0].source).toBe("match");
    expect(stored[0].marks?.[0].box?.w).toBeGreaterThan(0);
    expect(stored[0].measured).toBe(true);
    expect(stored[0].countApproval).toBe("pending");
  });
});
