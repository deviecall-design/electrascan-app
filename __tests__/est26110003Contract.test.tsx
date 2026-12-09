import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import JobFrame from "../components/desktop/JobFrame";
import { JobEstimateTab, JobMilestonesTab } from "../screens/JobSections";
import { formatAud } from "../lib/quoteTotals";
import { paymentSchedule } from "../lib/burndown";

vi.mock("../services/documentLabel", () => ({
  saveDocumentLabel: async () => undefined,
}));

vi.mock("../services/supabaseData", () => ({
  fetchScans: async () => ({
    data: [{
      id: "scan-3",
      estimate_ref: "EST-2611-0003",
      file_name: "Mark Arnesen Quoted Plans.pdf",
      client: "Mark Arnesen",
      detected_items: [{
        id: 1,
        symbol: "GPO",
        qty: 1,
        desc: "Board",
        rateCode: "",
        conf: 1,
        x: 0,
        y: 0,
        unitPrice: 33785,
        status: "confirmed",
      }],
    }],
    error: null,
  }),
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
  fetchMilestoneClaimsForProject: async () => ({ data: [], error: null }),
  claimWriteContext: async () => ({ tenantId: "tenant-1", ownerId: "user-1" }),
}));

import JobBurndownScreen from "../screens/JobBurndownScreen";

describe("EST-2611-0003 contract on the job", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ data: [] }) })));
  });

  it("shows the saved $31,809.25 contract on milestone claims, not the recomputed total", async () => {
    render(
      <MemoryRouter initialEntries={["/jobs/EST-2611-0003/milestones"]}>
        <Routes>
          <Route path="/jobs/:jobKey" element={<JobFrame />}>
            <Route path="estimate" element={<JobEstimateTab />} />
            <Route path="milestones" element={<JobMilestonesTab />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/\$31,809\.25/)).toBeInTheDocument();
    expect(screen.queryByText(/\$46,454\.38/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\$42,231\.25/)).not.toBeInTheDocument();
    const deposit = paymentSchedule(31809.25)[0];
    expect(screen.getByText(`$${formatAud(deposit.amount)} · ${deposit.pct}%`)).toBeInTheDocument();
  });

  it("describes the saved approval on the estimate detail", async () => {
    render(
      <MemoryRouter initialEntries={["/jobs/EST-2611-0003/estimate"]}>
        <Routes>
          <Route path="/jobs/:jobKey" element={<JobFrame />}>
            <Route path="estimate" element={<JobEstimateTab />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText("This quote is approved.")).toBeInTheDocument();
    expect(screen.getByText(/\$31,809\.25 inc GST/)).toBeInTheDocument();
  });

  it("keeps the burndown on that saved contract", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/jobs/EST-2611-0003/burndown"]}>
        <Routes>
          <Route element={<Outlet context={{ embedded: true }} />}>
            <Route path="/jobs/:jobKey/burndown" element={<JobBurndownScreen />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Saved contract \$31,809\.25 inc GST/)).toBeInTheDocument();
    expect(screen.getByText("Approved contract. Saved contract $31,809.25 inc GST. Costs reduce what is left of that price.")).toBeInTheDocument();
    expect(screen.getAllByText("$28,917.50 ex GST").length).toBeGreaterThan(0);
    expect(screen.queryByText(/\$42,231\.25/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\$46,454\.38/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Show inc GST" }));
    expect(screen.getAllByText("$31,809.25 inc GST").length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "Milestones" }));
    await user.click(screen.getByRole("tab", { name: "Claim status" }));
    expect(screen.getByText("Total contract value")).toBeInTheDocument();
    expect(screen.getAllByText("$31,809.25 inc GST").length).toBeGreaterThan(0);
  });
});
