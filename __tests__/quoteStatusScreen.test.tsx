import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("../services/supabaseData", () => ({
  fetchEstimates: async () => ({
    data: [{
      id: "est-3",
      reference: "EST-2611-0003",
      ref: "EST-2611-0003",
      client: "Mark Arnesen",
      project_name: "Mark Arnesen",
      margin_pct: 25,
      subtotal: 23134,
      value: 31809.25,
      status: "approved",
      approval_status: "approved",
    }],
    error: null,
  }),
  fetchScans: async () => ({ data: [], error: null }),
  fetchRateLibrary: async () => ({ data: [], error: null }),
}));

import ApprovalsScreen from "../screens/ApprovalsScreen";

describe("approved quote banner", () => {
  it("does not describe an approved quote as awaiting review", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ data: [] }) })));
    render(
      <MemoryRouter initialEntries={["/approvals?estimate=EST-2611-0003"]}>
        <ApprovalsScreen />
      </MemoryRouter>,
    );
    expect(await screen.findByText("EST-2611-0003 is approved for Mark Arnesen.")).toBeInTheDocument();
    expect(screen.getByText("Approved", { exact: true })).toBeInTheDocument();
    expect(screen.queryByText(/awaiting review/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send for approval" })).not.toBeInTheDocument();
    expect(screen.getByText("This quote is already approved.")).toBeInTheDocument();
    expect(screen.getByText(/1 timestamped event from this quote/)).toBeInTheDocument();
    expect(screen.queryByText(/1 timestamped events/)).not.toBeInTheDocument();
  });
});
