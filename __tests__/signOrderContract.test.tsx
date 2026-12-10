import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SignOrderStep from "../components/desktop/SignOrderStep";
import { printedEstimateTotal } from "../utils/estimatePdf";
import { computeQuoteTotals } from "../lib/quoteTotals";

const downloadEstimatePDF = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock("../services/supabaseData", () => ({
  fetchRateLibrary: vi.fn().mockResolvedValue({
    data: [{ code: "LT-1", description: "LED downlight", rate: 80, labour: 45 }],
    error: null,
  }),
}));

vi.mock("../utils/estimatePdf", async () => {
  const actual = await vi.importActual<typeof import("../utils/estimatePdf")>("../utils/estimatePdf");
  return {
    ...actual,
    downloadEstimatePDF,
    estimatePdfBase64: vi.fn(),
  };
});

const items = [{
  id: 1,
  symbol: "LT",
  qty: 3,
  desc: "Recessed downlight",
  rateCode: "LT-1",
  conf: 0.9,
  x: 10,
  y: 10,
  unitPrice: 200,
  status: "confirmed" as const,
  category: "Downlights",
}];

const contract = { subtotal: 23134, marginPct: 25, value: 31809.25 };

function renderStep(approvalStatus: "ready_for_approval" | "approved", reference: string) {
  return render(
    <SignOrderStep
      items={items}
      reference={reference}
      jobName="Mark Arnesen"
      siteAddress="1 Test St"
      marginPct={approvalStatus === "approved" ? 25 : 15}
      minVerifiedPct={null}
      approvalStatus={approvalStatus}
      contractQuote={contract}
      onBack={() => undefined}
      onSaved={() => undefined}
    />,
  );
}

describe("printed estimate total", () => {
  it("uses a stored contract when one is passed, and the live total otherwise", () => {
    expect(printedEstimateTotal(100, 25, 31809.25)).toBe(31809.25);
    expect(printedEstimateTotal(100, 25)).toBe(computeQuoteTotals(100, 25).total);
  });
});

describe("Sign and order contract", () => {
  it("shows the frozen total and no Send for signature on an approved quote", async () => {
    const user = userEvent.setup();
    downloadEstimatePDF.mockClear();
    renderStep("approved", "EST-2611-0003");

    const hero = (await screen.findAllByText("$28,917.50 ex GST")).find(node => (node as HTMLElement).style.fontSize === "32px");
    expect(hero).toBeTruthy();
    expect(hero).toHaveStyle({ color: "rgb(15, 23, 42)", opacity: "1" });
    expect(hero?.closest(".anim-in")).toBeNull();
    expect(screen.getAllByText("$31,809.25 inc GST")).toHaveLength(1);
    expect(screen.getByText("Approved")).toHaveStyle({ backgroundColor: "rgb(236, 253, 245)", color: "rgb(6, 95, 70)" });
    expect(screen.getAllByText("Takeoff 100% verified")[0]).toHaveStyle({ color: "rgb(31, 86, 230)", opacity: "1" });
    expect(screen.getAllByText("Approved contract is fixed at $28,917.50 ex GST. Takeoff lines have changed since approval.").length).toBeGreaterThan(0);
    expect(screen.getByText("This quote is approved.")).toHaveStyle({ color: "rgb(15, 23, 42)" });
    expect(screen.queryByRole("button", { name: "Send for signature" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Signer name")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Signer email")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send materials to supplier" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Download quote PDF" }));
    expect(downloadEstimatePDF).toHaveBeenCalledWith(expect.objectContaining({
      estimateNumber: "EST-2611-0003",
      contractIncGst: 31809.25,
    }));
  });

  it("keeps live pricing and Send for signature on a draft quote", async () => {
    renderStep("ready_for_approval", "EST-DRAFT-0001");

    expect(await screen.findByText(/Labour \$135\.00 ex GST/)).toBeInTheDocument();
    expect(screen.getAllByText("$431.25 ex GST").length).toBeGreaterThan(0);
    expect(screen.getAllByText("$474.38 inc GST")).toHaveLength(1);
    expect(screen.queryByText("$31,809.25 inc GST")).not.toBeInTheDocument();
    expect(screen.queryByText(/Approved contract is fixed/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send for signature" })).toBeEnabled();
    expect(screen.getByLabelText("Signer name")).toBeInTheDocument();
    expect(screen.getByLabelText("Signer email")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download quote PDF" })).toBeInTheDocument();
  });
});
