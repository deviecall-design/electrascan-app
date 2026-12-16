import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { StoredDetectedItem } from "../lib/scanRecord";
import { confirmTakeoffItem } from "../lib/countApproval";
import { legendFlags } from "../lib/legendMatch";
import TakeoffWorkspace from "../components/desktop/TakeoffWorkspace";

const fetchScanById = vi.hoisted(() => vi.fn());
const insertScan = vi.hoisted(() => vi.fn());
const updateScan = vi.hoisted(() => vi.fn());
const detectElectricalComponents = vi.hoisted(() => vi.fn());

vi.mock("../analyze_pdf", () => ({
  detectElectricalComponents: (...args: unknown[]) => detectElectricalComponents(...args),
}));

vi.mock("../services/supabaseData", () => ({
  fetchScanById: (...args: unknown[]) => fetchScanById(...args),
  fetchScans: vi.fn().mockResolvedValue({ data: [], error: null }),
  fetchEstimates: vi.fn().mockResolvedValue({ data: [], error: null }),
  insertScan: (...args: unknown[]) => insertScan(...args),
  updateScan: (...args: unknown[]) => updateScan(...args),
  fetchRateLibrary: vi.fn().mockResolvedValue({ data: [], error: null }),
  fetchMyMembership: async () => ({ data: { role: "member" }, error: null }),
}));

import ScanDetailScreen from "../screens/ScanDetailScreen";

function line(id: number, desc: string, qty: number, status: StoredDetectedItem["status"]): StoredDetectedItem {
  return {
    id,
    symbol: "EL",
    qty,
    desc,
    rateCode: "",
    conf: status === "confirmed" ? 0.62 : 0.41,
    x: 18,
    y: 22,
    unitPrice: 450,
    category: "Other",
    status,
  };
}

const floor = line(1, "Floor Heating Control", 5, "confirmed");
const towel = line(2, "Hardwired: Heated Towel Rail, Type", 3, "confirmed");
const porch = line(3, "Fictional porch sensor", 2, "ai");
const garden = line(4, "Fictional garden isolator", 1, "ai");
const others = Array.from({ length: 12 }, (_, index) =>
  line(5 + index, `Fictional other circuit ${index + 1}`, 1, index < 10 ? "confirmed" : "ai"),
);

function seedLegend() {
  sessionStorage.setItem("es-plan-context-v1", JSON.stringify({
    "fictional-plan.pdf": {
      pageCount: 2,
      legend: [
        ...Array.from({ length: 4 }, () => ({
          symbol: "PV",
          description: "Electrical: PV battery",
          quantity: 1,
          kind: "legend",
        })),
        { symbol: "PV", description: "Electrical: PV battery", quantity: 1, kind: "schedule" },
      ],
      schedules: [],
      notes: [],
    },
  }));
}

describe("takeoff confirm", () => {
  beforeEach(() => {
    sessionStorage.clear();
    fetchScanById.mockReset();
    insertScan.mockReset();
    updateScan.mockReset();
    detectElectricalComponents.mockReset();
    updateScan.mockResolvedValue({ data: { id: "scan-1" }, error: null });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ minVerifiedPct: null, defaultMarginPct: 15, supplierName: "Northwind Supply", supplierEmail: "" }),
    }));
  });

  it("matches a line id that was stored as text and names a missing line", () => {
    const items = [{ ...porch, id: "7" as unknown as number }];
    const confirmed = confirmTakeoffItem(items, 7, "member");
    expect(confirmed.allowed).toBe(true);
    expect(confirmed.items[0].status).toBe("confirmed");
    expect(confirmTakeoffItem(items, 99, "member")).toMatchObject({ allowed: false, reason: "missing" });
    const flags = legendFlags(
      Array.from({ length: 4 }, () => ({ symbol: "PV", description: "Electrical: PV battery", quantity: 1, kind: "legend" as const })),
      [{ desc: "Floor Heating Control", qty: 5, status: "confirmed" }],
    );
    expect(flags.filter(flag => flag.message.includes("PV battery"))).toHaveLength(1);
  });

  it("turns a confirmed Other line into a badge and confirms the lines that are still open", async () => {
    seedLegend();
    const user = userEvent.setup();
    const onChange = vi.fn();
    const initial = [floor, towel, porch, garden, ...others];
    function Harness() {
      const [items, setItems] = useState(initial);
      return (
        <TakeoffWorkspace
          items={items}
          file={null}
          fileName="fictional-plan.pdf"
          marginPct={15}
          minVerifiedPct={null}
          onChange={next => {
            onChange(next);
            setItems(next);
          }}
        />
      );
    }
    render(<Harness />);

    expect(screen.getByRole("status", { name: "Floor Heating Control confirmed" })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Hardwired: Heated Towel Rail, Type confirmed" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirm Floor Heating Control" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirm Hardwired: Heated Towel Rail, Type" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reject Floor Heating Control" })).toBeEnabled();
    expect(screen.getByLabelText("Count for Floor Heating Control")).toHaveValue(5);
    expect(screen.getByText(/5 × \$450\.00 ex GST · \$2,250\.00 ex GST/)).toBeInTheDocument();
    expect(screen.queryByText(/inc GST/)).not.toBeInTheDocument();

    const review = screen.getByRole("region", { name: "Confidence review" });
    expect(within(review).getAllByText("Electrical: PV battery is on the legend and was not found on the plan.")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Confirm Fictional porch sensor" }));
    expect(screen.getByRole("status", { name: "Fictional porch sensor confirmed" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirm Fictional porch sensor" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm Fictional garden isolator" })).toBeInTheDocument();
    expect(onChange).toHaveBeenCalled();
    const porchSaved = onChange.mock.calls.at(-1)?.[0] as StoredDetectedItem[];
    expect(porchSaved.find(item => item.desc === "Fictional porch sensor")?.status).toBe("confirmed");
    expect(porchSaved.find(item => item.desc === "Fictional garden isolator")?.status).toBe("ai");
    expect(porchSaved.filter(item => item.status === "confirmed").length).toBeGreaterThanOrEqual(13);

    await user.click(screen.getByRole("button", { name: "Confirm Fictional garden isolator" }));
    expect(screen.getByRole("status", { name: "Fictional garden isolator confirmed" })).toBeInTheDocument();
    await user.clear(screen.getByLabelText("Count for Floor Heating Control"));
    await user.type(screen.getByLabelText("Count for Floor Heating Control"), "6");
    expect(screen.getByRole("status", { name: "Floor Heating Control confirmed" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reject Hardwired: Heated Towel Rail, Type" }));
    expect(screen.getByRole("button", { name: "Confirm Hardwired: Heated Towel Rail, Type" })).toBeInTheDocument();
  });

  it("shows a save failure beside the lines and still marks the line confirmed", async () => {
    const user = userEvent.setup();
    updateScan.mockResolvedValue({ data: null, error: { message: "Sign in is required." } });
    fetchScanById.mockResolvedValue({
      data: {
        id: "scan-1",
        file_name: "fictional-plan.pdf",
        stage: "review",
        detected_items: [porch, garden, floor],
      },
      error: null,
    });
    render(
      <MemoryRouter initialEntries={["/detection/scan-1"]}>
        <Routes>
          <Route path="/detection/:id" element={<ScanDetailScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole("button", { name: "Confirm Fictional porch sensor" }));
    expect(screen.getByRole("status", { name: "Fictional porch sensor confirmed" })).toBeInTheDocument();
    const takeoff = screen.getByRole("region", { name: "Takeoff" });
    await waitFor(() => expect(within(takeoff).getByRole("alert")).toHaveTextContent("Sign in is required."));
    expect(within(takeoff).getByRole("alert")).toHaveTextContent("This confirmation was not saved.");
    expect(screen.getByRole("button", { name: "Confirm Fictional garden isolator" })).toBeInTheDocument();
    const saved = updateScan.mock.calls.map(call => call[1]?.detected_items ?? []).flat();
    expect(saved.some((item: { desc?: string; status?: string }) => item.desc === "Fictional porch sensor" && item.status === "confirmed")).toBe(true);
  });

  it("keeps a confirm made while the new scan is still being created", async () => {
    const user = userEvent.setup();
    let finishInsert: (value: unknown) => void = () => undefined;
    insertScan.mockImplementation(() => new Promise(resolve => { finishInsert = resolve; }));
    detectElectricalComponents.mockResolvedValue({
      page_count: 1,
      legend_items: [],
      components: [
        { type: "UNDERFLOOR_HEAT", quantity: 5, catalogue_item_name: "Floor Heating Control", unit_price: 450, confidence: 40, room: "Wing" },
        { type: "HEATED_TOWEL_RAIL", quantity: 3, catalogue_item_name: "Hardwired: Heated Towel Rail, Type", unit_price: 450, confidence: 42, room: "Bath" },
        ...Array.from({ length: 14 }, (_, index) => ({
          type: "POOL_OUTDOOR",
          quantity: 1,
          catalogue_item_name: `Fictional other circuit ${index + 1}`,
          unit_price: 450,
          confidence: 40,
          room: "Wing",
        })),
      ],
    });
    fetchScanById.mockResolvedValue({
      data: {
        id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
        file_name: "fictional.pdf",
        stage: "review",
        detected_items: [
          { id: 1, symbol: "EL", qty: 5, desc: "Floor Heating Control", rateCode: "", conf: 0.4, x: 1, y: 1, unitPrice: 450, status: "ai" },
        ],
      },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/detection/new"]}>
        <Routes>
          <Route path="/detection/:id" element={<ScanDetailScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["%PDF-fictional"], "fictional.pdf", { type: "application/pdf" });
    await user.upload(input, file);

    await user.click(await screen.findByRole("button", { name: "Confirm Floor Heating Control" }));
    expect(screen.getByRole("status", { name: "Floor Heating Control confirmed" })).toBeInTheDocument();
    finishInsert({ data: { id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee" }, error: null });

    await waitFor(() => {
      const saved = updateScan.mock.calls.some(call => {
        const items = (call[1]?.detected_items ?? []) as Array<{ desc?: string; status?: string }>;
        return items.some(item => item.desc === "Floor Heating Control" && item.status === "confirmed");
      });
      expect(saved).toBe(true);
    });
    expect(await screen.findByRole("status", { name: "Floor Heating Control confirmed" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirm Floor Heating Control" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm Hardwired: Heated Towel Rail, Type" })).toBeInTheDocument();
  });
});
