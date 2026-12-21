import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

vi.mock("../services/companyProfile", () => ({
  tenantBrandName: () => "Northwind",
}));

vi.mock("../services/supabaseData", () => ({
  fetchEstimates: vi.fn(),
  fetchScans: vi.fn(),
}));

import { fetchEstimates, fetchScans } from "../services/supabaseData";
import EstimateScreen from "../screens/EstimateScreen";

const estimates = [
  {
    id: "est-draft",
    reference: "EST-2612-0001",
    ref: "EST-2612-0001",
    client: "Northwind Depot",
    project_name: "Northwind Depot",
    status: "draft",
    subtotal: 1000,
    margin_pct: 10,
    value: 1210,
  },
  {
    id: "est-sent",
    reference: "EST-2612-0002",
    ref: "EST-2612-0002",
    client: "Harbour Street",
    project_name: "Harbour Street",
    status: "sent",
    subtotal: 2000,
    margin_pct: 10,
    value: 2420,
    days_since_sent: 2,
  },
  {
    id: "est-viewed",
    reference: "EST-2612-0003",
    ref: "EST-2612-0003",
    client: "Sample Workshop",
    project_name: "Sample Workshop",
    status: "viewed",
    subtotal: 500,
    margin_pct: 10,
    value: 605,
    days_since_sent: 1,
  },
  {
    id: "est-approved",
    reference: "EST-2612-0004",
    ref: "EST-2612-0004",
    client: "Example Fitout",
    project_name: "Example Fitout",
    status: "approved",
    approval_status: "approved",
    subtotal: 800,
    margin_pct: 10,
    value: 968,
    days_since_sent: 4,
  },
];

function pill(name: RegExp) {
  return screen.getByRole("button", { name });
}

describe("EstimateScreen filters", () => {
  beforeEach(() => {
    vi.mocked(fetchEstimates).mockResolvedValue({ data: estimates, error: null });
    vi.mocked(fetchScans).mockResolvedValue({ data: [], error: null });
  });

  it("uses the tenant brand and shows status counts with aria-pressed", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <EstimateScreen />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Every quote saved for Northwind/)).toBeInTheDocument();
    expect(screen.getByText(/Value is ex GST/)).toBeInTheDocument();
    expect(screen.queryByText(/Vesh Electrical/)).not.toBeInTheDocument();

    const all = pill(/^All/);
    expect(all).toHaveAttribute("aria-pressed", "true");
    expect(within(all).getByText("4")).toBeInTheDocument();
    expect(within(pill(/^Draft/)).getByText("1")).toBeInTheDocument();
    expect(within(pill(/^Sent/)).getByText("1")).toBeInTheDocument();
    expect(within(pill(/^Viewed/)).getByText("1")).toBeInTheDocument();
    expect(within(pill(/^Approved/)).getByText("1")).toBeInTheDocument();
    expect(pill(/^Sent/)).toHaveAttribute("aria-pressed", "false");

    await user.click(pill(/^Sent/));
    expect(pill(/^Sent/)).toHaveAttribute("aria-pressed", "true");
    expect(pill(/^All/)).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("EST-2612-0002")).toBeInTheDocument();
    expect(screen.queryByText("EST-2612-0001")).not.toBeInTheDocument();
    expect(screen.queryByText("EST-2612-0004")).not.toBeInTheDocument();
  });
});
