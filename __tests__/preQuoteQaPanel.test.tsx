import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import PreQuoteQaPanel from "../components/desktop/PreQuoteQaPanel";
import TakeoffWorkspace from "../components/desktop/TakeoffWorkspace";
import { runPreQuoteQa } from "../lib/preQuoteQa";
import type { StoredDetectedItem } from "../lib/scanRecord";

const fetchScanById = vi.hoisted(() => vi.fn());

vi.mock("../analyze_pdf", () => ({
  detectElectricalComponents: vi.fn(),
}));

vi.mock("../services/supabaseData", () => ({
  fetchScanById: (...args: unknown[]) => fetchScanById(...args),
  fetchScans: vi.fn().mockResolvedValue({ data: [], error: null }),
  fetchEstimates: vi.fn().mockResolvedValue({ data: [], error: null }),
  insertScan: vi.fn(),
  updateScan: vi.fn().mockResolvedValue({ data: null, error: null }),
  fetchRateLibrary: vi.fn().mockResolvedValue({
    data: [
      { code: "GPO-D", description: "Double GPO", rate: 95 },
      { code: "LT-REC", description: "Recessed downlight", rate: 85 },
    ],
    error: null,
  }),
  fetchMyMembership: async () => ({ data: { role: "member" }, error: null }),
}));

vi.mock("../services/workspaceSettings", () => ({
  fetchWorkspaceSettings: vi.fn().mockResolvedValue({
    minVerifiedPct: null,
    supplierName: "TLE",
    supplierEmail: "",
    defaultMarginPct: 15,
  }),
}));

vi.mock("../services/estimateReferenceService", () => ({
  peekNextReference: vi.fn().mockResolvedValue("EST-2612-0099"),
}));

import ScanDetailScreen from "../screens/ScanDetailScreen";

function line(partial: Partial<StoredDetectedItem> & Pick<StoredDetectedItem, "id" | "desc">): StoredDetectedItem {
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

const flagged: StoredDetectedItem[] = [
  line({ id: 1, desc: "Harbour kitchen double GPO", symbol: "GPO", qty: 4, rateCode: "GPO-D", unitPrice: 95, status: "confirmed", conf: 0.96 }),
  line({ id: 2, desc: "Harbour lounge downlight", symbol: "LT", group: "downlight", qty: 6, rateCode: "", unitPrice: 85, status: "ai", conf: 0.58 }),
  line({ id: 3, desc: "Fictional heated towel rail", symbol: "TR", group: "other", qty: 1, unitPrice: 0, status: "confirmed" }),
  line({ id: 4, desc: "Fictional garden isolator", symbol: "ISO", group: "other", qty: 0, unitPrice: 0, status: "confirmed" }),
  line({ id: 5, desc: "Harbour study data point", symbol: "DC", group: "data", qty: 2, unitPrice: 120, status: "confirmed" }),
  line({ id: 6, desc: "Harbour study data point", symbol: "DC", group: "data", qty: 2, unitPrice: 120, status: "confirmed" }),
];

const clear: StoredDetectedItem[] = [
  line({ id: 11, desc: "Harbour kitchen double GPO", symbol: "GPO", qty: 4, rateCode: "GPO-D", unitPrice: 95, status: "confirmed", conf: 0.96 }),
  line({ id: 12, desc: "Harbour lounge downlight", symbol: "LT", group: "downlight", qty: 6, rateCode: "LT-REC", unitPrice: 85, status: "confirmed", conf: 0.93 }),
];

describe("Pre-quote QA panel", () => {
  beforeEach(() => {
    fetchScanById.mockReset();
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("renders each check with a count and an all-clear state", () => {
    const issues = runPreQuoteQa(flagged, {
      rates: [{ code: "GPO-D", description: "Double GPO", rate: 95 }],
    });
    const { rerender } = render(<PreQuoteQaPanel result={issues} />);

    expect(screen.getByRole("heading", { name: "Pre-quote QA" })).toBeInTheDocument();
    expect(screen.getByLabelText(`${issues.checks[0].count} unconfirmed or low-confidence`)).toHaveTextContent(String(issues.checks[0].count));
    expect(screen.getByLabelText(`${issues.checks[1].count} unpriced or zero count`)).toHaveTextContent(String(issues.checks[1].count));
    expect(screen.getByLabelText(`${issues.checks[2].count} duplicate or ungrouped`)).toHaveTextContent(String(issues.checks[2].count));
    expect(screen.getByRole("button", { name: "Jump to Harbour lounge downlight line 2 (Unconfirmed or low-confidence)" })).toBeInTheDocument();

    rerender(<PreQuoteQaPanel result={runPreQuoteQa(clear, { rates: [
      { code: "GPO-D", description: "Double GPO", rate: 95 },
      { code: "LT-REC", description: "Recessed downlight", rate: 85 },
    ] })} />);
    expect(screen.getByRole("status")).toHaveTextContent("All clear. No pre-quote issues found.");
  });

  it("jumps to the affected takeoff line", async () => {
    const user = userEvent.setup();
    render(
      <TakeoffWorkspace
        items={flagged}
        file={null}
        fileName="harbour-st-fictional-plan.pdf"
        marginPct={15}
        minVerifiedPct={null}
        onChange={() => undefined}
      />,
    );

    const panel = await screen.findByRole("region", { name: "Takeoff" });
    const jump = within(panel).getByRole("button", { name: "Jump to Fictional heated towel rail line 3 (Unpriced or zero count)" });
    await user.click(jump);
    const target = document.getElementById("qa-line-3");
    expect(target).toBeTruthy();
    await waitFor(() => expect(target).toHaveFocus());
  });

  it("keeps Build estimate and Save for approval enabled while issues are flagged", async () => {
    const user = userEvent.setup();
    fetchScanById.mockResolvedValue({
      data: {
        id: "scan-harbour-qa",
        file_name: "harbour-st-fictional-plan.pdf",
        client: "Harbour Street Fit-out",
        stage: "review",
        detected_items: flagged,
      },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/detection/scan-harbour-qa"]}>
        <Routes>
          <Route path="/detection/:id" element={<ScanDetailScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: "Pre-quote QA" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Build estimate" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Price & send" }));
    expect(await screen.findByRole("heading", { name: "Pre-quote QA" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save for approval" })).toBeEnabled();
  });
});
