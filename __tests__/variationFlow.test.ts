import { describe, expect, it } from "vitest";
import { savedContract } from "../lib/savedContract";
import {
  VARIATION_STEPS,
  buildVariationJobs,
  contractItemsFromTakeoff,
  variationFlow,
  variationMoney,
  variationStepStates,
  type VariationEstimateSignal,
  type VariationFlowInput,
} from "../lib/variationFlow";

const baseQuote: VariationEstimateSignal = {
  reference: "EST-2612-0001",
  status: "approved",
  approval_status: "approved",
  value: 11000,
  subtotal: 8000,
  margin_pct: 25,
};

function flow(overrides: Partial<VariationFlowInput> = {}) {
  return variationFlow({
    versionCount: 1,
    hasLineChanges: false,
    quotes: [],
    takeoffScanId: "scan-1",
    ...overrides,
  });
}

describe("variation steps", () => {
  it("uses the same six steps as Approvals", () => {
    expect(VARIATION_STEPS).toEqual([
      "Draft",
      "Submitted",
      "Builder review",
      "Re-estimate request",
      "New estimate",
      "Final approval",
    ]);
  });

  it("marks completed, current, and upcoming steps", () => {
    expect(variationStepStates({ currentIndex: 0, allComplete: false })).toEqual([
      "current", "upcoming", "upcoming", "upcoming", "upcoming", "upcoming",
    ]);
    expect(variationStepStates({ currentIndex: 2, allComplete: false })).toEqual([
      "done", "done", "current", "upcoming", "upcoming", "upcoming",
    ]);
    expect(variationStepStates({ currentIndex: 6, allComplete: true }).every(state => state === "done")).toBe(true);
  });
});

describe("variation primary action", () => {
  it("asks for the revised drawing when only the original plan exists", () => {
    const state = flow({ quotes: [baseQuote] });
    expect(state.phase).toBe("needs_revised_plan");
    expect(state.currentIndex).toBe(0);
    expect(state.stepLabel).toBe("Draft");
    expect(state.headline).toBe("You need to upload the revised drawing.");
    expect(state.waitingOn).toBe("you");
    expect(state.primary).toEqual({ id: "upload_revised_plan", label: "Upload revised plan" });
    expect(state.secondary.map(action => action.id)).toEqual(["open_takeoff"]);
    expect(state.allComplete).toBe(false);
  });

  it("does not treat an approved original quote as an approved variation", () => {
    const state = flow({ quotes: [baseQuote] });
    expect(state.phase).not.toBe("approved");
    expect(state.primary?.id).not.toBe("draft_invoice");
  });

  it("prices a compared revision before anyone can submit it", () => {
    const state = flow({ versionCount: 2, hasLineChanges: true });
    expect(state.phase).toBe("needs_pricing");
    expect(state.chip).toBe("Draft");
    expect(state.headline).toBe("You need to create a new estimate for this variation.");
    expect(state.primary).toEqual({ id: "create_new_estimate", label: "Create new estimate" });
    expect(state.secondary.map(action => action.id)).toEqual(["upload_revised_plan", "export_pdf", "export_csv", "open_takeoff"]);
  });

  it("asks for another drawing when the revision matches the last takeoff", () => {
    const state = flow({ versionCount: 2, hasLineChanges: false, takeoffScanId: null });
    expect(state.headline).toBe("You need to upload a drawing that changed.");
    expect(state.primary?.id).toBe("upload_revised_plan");
    expect(state.secondary).toEqual([]);
  });

  it("puts a saved, unsent variation quote on Submitted", () => {
    const state = flow({
      versionCount: 2,
      hasLineChanges: true,
      quotes: [
        baseQuote,
        { reference: "EST-2612-0002", status: "draft", approval_status: "ready_for_approval", value: 12000 },
      ],
    });
    expect(state.phase).toBe("ready_to_submit");
    expect(state.currentIndex).toBe(1);
    expect(state.stepLabel).toBe("Submitted");
    expect(state.chip).toBe("Ready to submit");
    expect(state.headline).toBe("You need to submit this variation.");
    expect(state.primary?.id).toBe("submit_for_approval");
    expect(state.approvalsLabel).toBe("Ready for approval");
    expect(state.secondary.map(action => action.id)).not.toContain("draft_invoice");
  });

  it("waits on the builder once the quote is sent for signature", () => {
    const state = flow({
      versionCount: 2,
      hasLineChanges: true,
      quotes: [
        baseQuote,
        { reference: "EST-2612-0002", status: "sent", approval_status: "sent_for_signature", value: 12000 },
      ],
    });
    expect(state.phase).toBe("waiting_on_builder");
    expect(state.currentIndex).toBe(2);
    expect(state.stepLabel).toBe("Builder review");
    expect(state.headline).toBe("Waiting on the builder.");
    expect(state.waitingOn).toBe("builder");
    expect(state.primary).toEqual({ id: "open_approvals", label: "Open in Approvals" });
    expect(state.detail).toMatch(/Sent for signature/);
    expect(state.secondary.map(action => action.id)).toEqual(["export_pdf", "export_csv", "open_takeoff"]);
  });

  it("treats a returned quote as a new estimate against the original", () => {
    const state = flow({
      versionCount: 2,
      hasLineChanges: true,
      quotes: [
        baseQuote,
        { reference: "EST-2612-0002", status: "draft", approval_status: "returned", value: 12000 },
      ],
    });
    expect(state.phase).toBe("returned");
    expect(state.currentIndex).toBe(4);
    expect(state.stepLabel).toBe("New estimate");
    expect(state.headline).toBe("Returned: create a new estimate against EST-2612-0002.");
    expect(state.waitingOn).toBe("you");
    expect(state.primary).toEqual({ id: "create_new_estimate", label: "Create new estimate" });
    expect(state.detail).toMatch(/Vesh staff/);
    expect(state.detail.toLowerCase()).toMatch(/only for vesh/);
    expect([...state.secondary, state.primary].map(action => action?.id)).not.toContain("draft_invoice");
  });

  it("treats a rejected status the same as returned, not as ready for approval", () => {
    const state = flow({
      versionCount: 2,
      hasLineChanges: true,
      quotes: [
        baseQuote,
        { reference: "EST-2612-0008", status: "rejected", value: 12000 },
      ],
    });
    expect(state.phase).toBe("returned");
    expect(state.primary?.id).toBe("create_new_estimate");
    expect(state.approvalsLabel).toBe("Returned");
  });

  it("moves to New estimate when a later draft follows a quote the builder already saw", () => {
    const state = flow({
      versionCount: 2,
      hasLineChanges: true,
      quotes: [
        baseQuote,
        { reference: "EST-2612-0002", status: "rejected", value: 12000 },
        { reference: "EST-2612-0003", status: "draft", approval_status: "ready_for_approval", value: 12500 },
      ],
    });
    expect(state.phase).toBe("new_estimate");
    expect(state.currentIndex).toBe(4);
    expect(state.stepLabel).toBe("New estimate");
    expect(state.headline).toBe("You need to submit the new estimate.");
    expect(state.primary?.id).toBe("submit_for_approval");
  });

  it("offers the invoice only after builder approval", () => {
    const state = flow({
      versionCount: 2,
      hasLineChanges: true,
      quotes: [
        baseQuote,
        { reference: "EST-2612-0002", status: "approved", approval_status: "approved", value: 12000 },
      ],
    });
    expect(state.phase).toBe("approved");
    expect(state.allComplete).toBe(true);
    expect(state.currentIndex).toBe(6);
    expect(state.stepLabel).toBe("Final approval");
    expect(state.headline).toBe("You need to draft the client variation invoice.");
    expect(state.primary).toEqual({ id: "draft_invoice", label: "Draft client variation invoice" });
    expect(state.secondary.map(action => action.id)).toContain("open_approvals");
    expect(variationStepStates(state).every(step => step === "done")).toBe(true);
  });

  it("stops asking for an invoice once materials have been sent", () => {
    const state = flow({
      versionCount: 2,
      hasLineChanges: true,
      quotes: [{ reference: "EST-2612-0002", status: "approved", approval_status: "materials_sent", value: 12000 }],
    });
    expect(state.phase).toBe("materials_sent");
    expect(state.headline).toBe("Nothing is waiting.");
    expect(state.waitingOn).toBe("nobody");
    expect(state.primary?.id).toBe("open_approvals");
    expect(state.secondary.map(action => action.id)).toContain("draft_invoice");
  });

  it("does not count the original quote on both plans as the variation", () => {
    const jobs = buildVariationJobs([
      {
        id: "a",
        file_name: "Level 1.pdf",
        estimate_ref: "EST-2612-0001",
        started_at: "2026-11-01",
        detected_items: [{ id: 1, symbol: "GPO", qty: 1, desc: "Double GPO", rateCode: "", conf: 1, x: 0, y: 0, unitPrice: 100, materialUnit: 100, labourUnit: 0 }],
      },
      {
        id: "b",
        file_name: "revised.pdf",
        revision_of: "doc:level 1",
        estimate_ref: "EST-2612-0001",
        started_at: "2026-11-02",
        detected_items: [{ id: 1, symbol: "GPO", qty: 2, desc: "Double GPO", rateCode: "", conf: 1, x: 0, y: 0, unitPrice: 100, materialUnit: 100, labourUnit: 0 }],
      },
    ], [{ reference: "EST-2612-0001", status: "sent", approval_status: "sent_for_signature", value: 11000 }]);
    expect(jobs[0].flow.phase).toBe("needs_pricing");
    expect(jobs[0].flow.primary?.id).toBe("create_new_estimate");
    expect(jobs[0].revisedEstimate).toBeNull();
  });

  it("clears the next action when the variation report was superseded", () => {
    const state = flow({
      versionCount: 2,
      hasLineChanges: true,
      quotes: [{ reference: "EST-2612-0002", status: "sent", approval_status: "sent_for_signature" }],
      reportStatus: "superseded",
    });
    expect(state.phase).toBe("superseded");
    expect(state.chip).toBe("Superseded");
    expect(state.headline).toBe("This variation was replaced.");
    expect(state.waitingOn).toBe("nobody");
    expect(state.primary).toBeNull();
    expect(state.currentIndex).toBe(2);
    expect(state.secondary.map(action => action.id)).toEqual(["export_pdf", "export_csv"]);
  });

  it("keeps a single primary action in every live phase", () => {
    const cases: Array<Partial<VariationFlowInput>> = [
      {},
      { versionCount: 2, hasLineChanges: true },
      { versionCount: 2, hasLineChanges: true, quotes: [{ reference: "EST-1", approval_status: "ready_for_approval", status: "draft" }] },
      { versionCount: 2, hasLineChanges: true, quotes: [{ reference: "EST-1", approval_status: "sent_for_signature", status: "sent" }] },
      { versionCount: 2, hasLineChanges: true, quotes: [{ reference: "EST-1", status: "rejected" }] },
      { versionCount: 2, hasLineChanges: true, quotes: [{ reference: "EST-1", approval_status: "approved", status: "approved" }] },
      { versionCount: 2, hasLineChanges: true, quotes: [{ reference: "EST-1", approval_status: "materials_sent", status: "approved" }] },
    ];
    for (const input of cases) {
      const state = flow(input);
      expect(state.primary).not.toBeNull();
      const ids = [state.primary!.id, ...state.secondary.map(action => action.id)];
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});

describe("variation contract figures", () => {
  const lines = contractItemsFromTakeoff([
    { description: "Double GPO", qty: 2, unitPrice: 100, materialUnit: 100, labourUnit: 20 },
  ]);

  it("uses the saved contract when the stored value disagrees with the takeoff", () => {
    const figure = variationMoney({
      baseEstimate: { value: 31809.25, subtotal: 23134, margin_pct: 25, approval_status: "approved", status: "approved" },
      baseItems: [{ qty: 1, unitPrice: 33785, status: "confirmed" }],
      revisedEstimate: { value: 35000, subtotal: 25000, margin_pct: 25, approval_status: "approved", status: "approved" },
      revisedItems: [{ qty: 1, unitPrice: 40000, status: "confirmed" }],
    });
    expect(figure.original).toEqual(savedContract({
      items: [{ qty: 1, unitPrice: 33785, status: "confirmed" }],
      subtotal: 23134,
      marginPct: 25,
      value: 31809.25,
      locked: true,
    }));
    expect(figure.original?.incGst).toBe(31809.25);
    expect(figure.original?.basis).toBe("saved");
    expect(figure.next?.incGst).toBe(35000);
    expect(figure.variationIncGst).toBe(3190.75);
    expect(figure.caption).toBe("Saved contract, inc GST.");
  });

  it("estimates from the takeoff when no quote is saved", () => {
    const figure = variationMoney({
      baseEstimate: null,
      baseItems: lines,
      revisedEstimate: null,
      revisedItems: contractItemsFromTakeoff([
        { description: "Double GPO", qty: 4, unitPrice: 100, materialUnit: 100, labourUnit: 20 },
      ]),
    });
    expect(figure.original?.basis).toBe("estimated");
    expect(figure.next?.basis).toBe("estimated");
    expect(figure.original?.incGst).toBeGreaterThan(0);
    expect(figure.variationIncGst).toBeCloseTo((figure.next!.incGst - figure.original!.incGst), 2);
    expect(figure.caption).toMatch(/not a saved contract/);
  });

  it("reuses the original quote margin when the revision has no saved quote", () => {
    const figure = variationMoney({
      baseEstimate: { value: 1375, subtotal: 1000, margin_pct: 25, approval_status: "approved", status: "approved" },
      baseItems: [{ qty: 1, unitPrice: 1000, status: "confirmed" }],
      revisedEstimate: null,
      revisedItems: [{ qty: 1, unitPrice: 1100, status: "confirmed" }],
    });
    expect(figure.original?.incGst).toBe(1375);
    expect(figure.original?.basis).toBe("saved");
    expect(figure.next?.basis).toBe("estimated");
    expect(figure.next?.incGst).toBe(1512.5);
    expect(figure.variationIncGst).toBe(137.5);
  });

  it("leaves the variation blank until a revised price exists", () => {
    const figure = variationMoney({
      baseEstimate: baseQuote,
      baseItems: lines,
      revisedEstimate: null,
      revisedItems: null,
    });
    expect(figure.original?.basis).toBe("saved");
    expect(figure.original?.incGst).toBe(11000);
    expect(figure.variationIncGst).toBeNull();
    expect(figure.next).toBeNull();
    expect(figure.caption).toMatch(/not priced yet/);
  });
});

describe("variation job list", () => {
  it("keeps separate plans apart and shows each job's step", () => {
    const jobs = buildVariationJobs([
      {
        id: "harbour",
        client: "Harbour Street units",
        file_name: "harbour.pdf",
        started_at: "2026-11-01",
        detected_items: [{ id: 1, symbol: "GPO", qty: 2, desc: "Double GPO", rateCode: "", conf: 1, x: 0, y: 0, unitPrice: 80, materialUnit: 80, labourUnit: 20 }],
      },
      {
        id: "river-1",
        client: null,
        file_name: "Riverside board.pdf",
        estimate_ref: "EST-2612-0001",
        started_at: "2026-11-02",
        detected_items: [{ id: 1, symbol: "SW", qty: 1, desc: "Switchboard", rateCode: "", conf: 1, x: 0, y: 0, unitPrice: 400, materialUnit: 400, labourUnit: 100 }],
      },
      {
        id: "river-2",
        client: null,
        file_name: "revised.pdf",
        revision_of: "doc:riverside board",
        estimate_ref: "EST-2612-0002",
        started_at: "2026-11-05",
        detected_items: [{ id: 1, symbol: "SW", qty: 1, desc: "Switchboard", rateCode: "", conf: 1, x: 0, y: 0, unitPrice: 500, materialUnit: 500, labourUnit: 100 }],
      },
    ], [
      { reference: "EST-2612-0001", status: "approved", approval_status: "approved", value: 11000, subtotal: 8000, margin_pct: 25 },
      { reference: "EST-2612-0002", status: "sent", approval_status: "sent_for_signature", value: 13200, subtotal: 9600, margin_pct: 25 },
    ]);

    expect(jobs.map(job => job.title)).toEqual(["Riverside board", "Harbour Street units"]);
    expect(jobs[0].flow.headline).toBe("Waiting on the builder.");
    expect(jobs[0].flow.chip).toBe("Waiting on builder");
    expect(jobs[0].quoteReference).toBe("EST-2612-0002");
    expect(jobs[0].money.original?.incGst).toBe(11000);
    expect(jobs[0].money.next?.incGst).toBe(13200);
    expect(jobs[0].money.variationIncGst).toBe(2200);
    expect(jobs[1].flow.headline).toBe("You need to upload the revised drawing.");
    expect(jobs[1].flow.chip).toBe("Draft");
  });
});
