import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import EstimateBoard from "../components/desktop/EstimateBoard";
import type { QuoteTotals } from "../lib/quoteTotals";

const totals: QuoteTotals = {
  subtotal: 100,
  marginAmount: 15,
  gst: 11.5,
  total: 126.5,
  marginPct: 15,
  gstRatePct: 10,
};

describe("estimate quote table on a narrow screen", () => {
  it("names the wide price table so it can be scrolled, and wraps the labour line", () => {
    render(
      <EstimateBoard
        companyName="Vesh Electrical"
        licence="EC-1"
        estimateId="EST-2612-0007"
        planLabel="Harbour St"
        client="Harbour St"
        site="1 Harbour St"
        status="Draft"
        date="3 Dec 2026"
        totals={totals}
        marginPct={15}
        onMargin={() => undefined}
        marginLocked={false}
        lineCount={1}
        unpricedCount={0}
        materials={80}
        labour={20}
        labourByRole={[{
          roleName: "Tradesman",
          hours: 12,
          rate: 140,
          multiplier: 1.5,
          amount: 2520,
          chargeType: "hourly",
        }]}
        sections={[{
          category: "Power",
          total: 100,
          lines: [{ key: "gpo", description: "Double GPO", qty: 2, unit: "ea", rate: 50, total: 100 }],
        }]}
        onQty={() => undefined}
        onRate={() => undefined}
        onPdf={() => undefined}
        pdfBusy={false}
        onExcel={() => undefined}
        excelBusy={false}
        onExcelFile={() => undefined}
        excelError={null}
        excelPreview={null}
        onApplyExcel={() => undefined}
        onDismissExcel={() => undefined}
        onSave={() => undefined}
        saveBusy={false}
        saveDisabled={false}
        saveLabel="Save quote"
        blockReason={null}
        suggestion="Ready to save."
        onBack={() => undefined}
      />,
    );

    const region = screen.getByLabelText("Price lines for Power");
    expect(region).toHaveClass("es-scroll-x");
    expect(region).toHaveAttribute("tabindex", "0");
    const margin = screen.getByLabelText("Quote margin percent");
    expect(margin).toHaveStyle({ minHeight: "44px" });
    const labour = screen.getByText(/Tradesman/).parentElement;
    expect(labour).toHaveStyle({ flexWrap: "wrap" });
  });
});