import { describe, expect, it } from "vitest";
import { DEFAULT_ASSEMBLIES } from "../lib/assemblies";
import { confirmTakeoffItem, canApproveMeasuredCounts } from "../lib/countApproval";
import { readDetectedItems } from "../lib/scanRecord";
import { applyMeasuredMatches } from "../lib/symbolMatch/apply";
import type { PlanBox, PlanMark, StoredDetectedItem } from "../lib/scanRecord";
import type { SymbolHit } from "../lib/symbolMatch/types";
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

function boxMark(page: number, box: PlanBox, confidence = 0.9): PlanMark {
  return {
    x: box.x + box.w / 2,
    y: box.y + box.h / 2,
    page,
    box: { ...box },
    source: "match",
    confidence,
    rejected: false,
  };
}

function hit(box: PlanBox, confidence = 0.9): SymbolHit {
  return { box, confidence, rotation: 0, mirrored: false };
}

function measuredLine(overrides: Partial<StoredDetectedItem> = {}): StoredDetectedItem {
  const marks = overrides.marks ?? [boxMark(0, { x: 10, y: 10, w: 6, h: 6 })];
  return {
    id: 7,
    symbol: "GPO",
    qty: marks.filter(mark => !mark.rejected).length,
    desc: "Fixture GPO",
    rateCode: "GPO-D",
    conf: 0.8,
    x: marks[0]?.x ?? 0,
    y: marks[0]?.y ?? 0,
    group: "gpo",
    status: "ai",
    measured: true,
    countApproval: "pending",
    unit: "ea",
    marks,
    ...overrides,
  };
}

describe("keeping matches on a line that already exists", () => {
  const pageOne = [
    boxMark(0, { x: 10, y: 12, w: 6, h: 6 }, 0.8),
    boxMark(0, { x: 40, y: 12, w: 6, h: 6 }, 0.7),
  ];
  const bystander: StoredDetectedItem = {
    ...measuredLine(),
    id: 3,
    desc: "Leave this line alone",
    qty: 1,
  };

  it("merges a second page into the line and keeps the first page's marks", () => {
    const line = measuredLine({ marks: pageOne, qty: 2, x: pageOne[0].x, y: pageOne[0].y });
    const next = applyMeasuredMatches([bystander, line], {
      target: { kind: "existing", id: line.id },
      pageIndex: 1,
      hits: [
        hit({ x: 12, y: 30, w: 6, h: 6 }, 0.91),
        hit({ x: 48, y: 30, w: 6, h: 6 }, 0.88),
        hit({ x: 72, y: 30, w: 6, h: 6 }, 0.93),
      ],
    });
    const merged = next.find(item => item.id === line.id);
    expect(next.find(item => item.id === bystander.id)?.qty).toBe(1);
    expect(merged?.qty).toBe(5);
    expect(merged?.marks?.filter(mark => mark.page === 0)).toEqual(pageOne);
    expect(merged?.marks?.filter(mark => mark.page === 1)).toHaveLength(3);
    expect(merged?.x).toBe(pageOne[0].x);
    expect(merged?.y).toBe(pageOne[0].y);
    expect(merged?.rateCode).toBe("GPO-D");
  });

  it("does not double-count a same-page re-run, and a manual line stays manual", () => {
    const line = measuredLine({
      marks: pageOne,
      qty: 2,
      status: "added",
      countApproval: "pending",
    });
    const next = applyMeasuredMatches([line], {
      target: { kind: "existing", id: line.id },
      pageIndex: 0,
      hits: pageOne.map(mark => hit(mark.box!, mark.confidence)),
    });
    expect(next[0].qty).toBe(2);
    expect(next[0].marks).toHaveLength(2);
    expect(next[0].marks?.map(mark => mark.box)).toEqual(pageOne.map(mark => mark.box));
    expect(next[0].status).toBe("added");
    expect(next[0].countApproval).toBe("pending");
  });

  it("adds only the boxes that do not overlap marks already on this page", () => {
    const exact = boxMark(0, { x: 10, y: 10, w: 8, h: 8 });
    const shifted = boxMark(0, { x: 30, y: 10, w: 8, h: 8 });
    const wide = boxMark(0, { x: 60, y: 40, w: 20, h: 4 });
    const otherPage = boxMark(1, { x: 10, y: 80, w: 6, h: 6 });
    const line = measuredLine({
      marks: [exact, shifted, wide, otherPage],
      qty: 4,
    });
    const fresh = { x: 10, y: 80, w: 6, h: 6 };
    const next = applyMeasuredMatches([line], {
      target: { kind: "existing", id: line.id },
      pageIndex: 0,
      hits: [
        hit(exact.box!),
        hit({ x: 32, y: 12, w: 8, h: 8 }),
        hit({ x: 68, y: 40, w: 4, h: 4 }),
        hit(fresh, 0.96),
      ],
    });
    const marks = next[0].marks ?? [];
    expect(next[0].qty).toBe(5);
    expect(marks.filter(mark => mark.page === 1)).toEqual([otherPage]);
    expect(marks.filter(mark => mark.page === 0)).toHaveLength(4);
    expect(marks.some(mark => mark.box && mark.box.x === fresh.x && mark.box.y === fresh.y && mark.page === 0)).toBe(true);
    expect(marks.filter(mark => mark.page === 0 && mark.box?.x === exact.box!.x && mark.box?.y === exact.box!.y)).toHaveLength(1);
  });

  it("leaves an approved line approved when the re-run does not change the count", () => {
    const line = measuredLine({
      marks: pageOne,
      qty: 2,
      status: "confirmed",
      countApproval: "approved",
    });
    const next = applyMeasuredMatches([line], {
      target: { kind: "existing", id: line.id },
      pageIndex: 0,
      hits: pageOne.map(mark => hit(mark.box!, 0.99)),
    });
    expect(next[0].qty).toBe(2);
    expect(next[0].countApproval).toBe("approved");
    expect(next[0].status).toBe("confirmed");
    expect(next[0].marks?.map(mark => ({ page: mark.page, box: mark.box }))).toEqual(
      pageOne.map(mark => ({ page: mark.page, box: mark.box })),
    );
  });

  it("returns an approved line to pending when the merged count changes, and keeps a manual line manual", () => {
    const approved = measuredLine({
      id: 7,
      marks: pageOne,
      qty: 2,
      status: "confirmed",
      countApproval: "approved",
    });
    const added = applyMeasuredMatches([approved], {
      target: { kind: "existing", id: approved.id },
      pageIndex: 0,
      hits: [
        ...pageOne.map(mark => hit(mark.box!)),
        hit({ x: 80, y: 70, w: 6, h: 6 }, 0.9),
      ],
    });
    expect(added[0].qty).toBe(3);
    expect(added[0].countApproval).toBe("pending");
    expect(added[0].status).toBe("ai");
    expect(added[0].marks?.filter(mark => mark.page === 0 && mark.box?.x === 10)).toHaveLength(1);

    const manual = measuredLine({
      id: 8,
      marks: pageOne,
      qty: 2,
      status: "added",
      countApproval: "pending",
    });
    const grown = applyMeasuredMatches([manual], {
      target: { kind: "existing", id: manual.id },
      pageIndex: 1,
      hits: [hit({ x: 20, y: 50, w: 6, h: 6 })],
    });
    expect(grown[0].qty).toBe(3);
    expect(grown[0].status).toBe("added");
    expect(grown[0].countApproval).toBe("pending");
    expect(grown[0].marks?.some(mark => mark.page === 0)).toBe(true);
    expect(grown[0].marks?.some(mark => mark.page === 1)).toBe(true);
  });
});
