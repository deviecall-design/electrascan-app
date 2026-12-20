import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import JobFrame from "../components/desktop/JobFrame";
import { JobMilestonesTab } from "../screens/JobSections";

const { estimateStatus } = vi.hoisted(() => ({
  estimateStatus: { approval: "approved" as string },
}));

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
      status: estimateStatus.approval === "approved" ? "approved" : "sent",
      approval_status: estimateStatus.approval,
    }],
    error: null,
  }),
  fetchMilestoneClaimsForProject: async () => ({ data: [], error: null }),
  claimWriteContext: async () => ({ tenantId: "tenant-1", ownerId: "user-1" }),
}));

import JobBurndownScreen from "../screens/JobBurndownScreen";

const posts: Array<{ url: string; body: Record<string, unknown> }> = [];

function renderMilestones() {
  render(
    <MemoryRouter initialEntries={["/jobs/EST-2611-0003/milestones"]}>
      <Routes>
        <Route path="/jobs/:jobKey" element={<JobFrame />}>
          <Route path="milestones" element={<JobMilestonesTab />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

function renderBurndown() {
  render(
    <MemoryRouter initialEntries={["/jobs/EST-2611-0003/burndown?tab=milestones"]}>
      <Routes>
        <Route element={<Outlet context={{ embedded: true }} />}>
          <Route path="/jobs/:jobKey/burndown" element={<JobBurndownScreen />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe("milestone activation on an approved job", () => {
  beforeEach(() => {
    estimateStatus.approval = "approved";
    localStorage.clear();
    posts.length = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "POST") {
        posts.push({ url, body: JSON.parse(String(init.body)) });
        return { ok: true, json: async () => ({ data: { id: "saved-1" } }) };
      }
      return { ok: true, json: async () => ({ data: [] }) };
    }));
  });

  it("initiates the deposit, then lets the next stage activate after the claim", async () => {
    const user = userEvent.setup();
    renderMilestones();

    expect(await screen.findByRole("heading", { name: "Milestones" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Initiate deposit" }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Submit claim" })).not.toBeInTheDocument();
    expect(screen.getByText(/Claim Deposit on signing before activating this stage/)).toBeInTheDocument();

    await user.click(screen.getAllByRole("button", { name: "Initiate deposit" })[0]);
    expect(await screen.findByText(/Deposit on signing is ready to claim/)).toBeInTheDocument();
    expect(posts[0]).toMatchObject({
      url: "/api/beta/records?kind=claims",
      body: { project_id: "EST-2611-0003", milestone_id: "deposit", status: "ready" },
    });
    expect(screen.getAllByText("Ready to Claim").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "Submit claim" }).length).toBeGreaterThan(0);

    await user.click(screen.getAllByRole("button", { name: "Submit claim" })[0]);
    expect(await screen.findByText(/Deposit on signing submitted/)).toBeInTheDocument();
    expect(posts[1]).toMatchObject({
      body: { milestone_id: "deposit", status: "draft" },
    });
    expect(screen.getAllByRole("button", { name: "Activate Rough-in complete" }).length).toBeGreaterThan(0);
  });

  it("blocks initiation until the quote is approved", async () => {
    estimateStatus.approval = "sent_for_signature";
    renderMilestones();

    expect(await screen.findByRole("heading", { name: "Milestones" })).toBeInTheDocument();
    expect(screen.getAllByText("Approve this quote before initiating milestone progress.").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Initiate deposit" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit claim" })).not.toBeInTheDocument();
  });

  it("initiates the deposit from the burndown milestones view when no job dates are saved", async () => {
    const user = userEvent.setup();
    renderBurndown();

    expect(await screen.findByRole("heading", { name: "Milestones" })).toBeInTheDocument();
    expect(screen.getByText("Deposit on signing")).toBeInTheDocument();
    expect(screen.getAllByText(/Pending/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Submit claim" })).not.toBeInTheDocument();

    await user.click(screen.getAllByRole("button", { name: "Initiate deposit" })[0]);
    expect(await screen.findByText(/Deposit on signing is ready to claim/)).toBeInTheDocument();
    expect(posts[0].body).toMatchObject({ milestone_id: "deposit", status: "ready" });
    expect(screen.getByRole("button", { name: "Submit claim" })).toBeInTheDocument();
  });
});
