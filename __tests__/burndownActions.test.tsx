import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";

vi.mock("../services/supabaseData", () => ({
  fetchScans: async () => ({
    data: [{
      id: "scan-1",
      estimate_ref: "EST-2611-0004",
      file_name: "Sirius.pdf",
      client: "Client not set",
      detected_items: [{
        id: 1,
        symbol: "GPO",
        qty: 4,
        desc: "Double GPO",
        rateCode: "",
        conf: 1,
        x: 0,
        y: 0,
        unitPrice: 100,
        status: "confirmed",
      }],
    }],
    error: null,
  }),
  fetchEstimates: async () => ({
    data: [{
      id: "est-1",
      reference: "EST-2611-0004",
      ref: "EST-2611-0004",
      client: "Client not set",
      project_name: "Sirius",
      margin_pct: 25,
      subtotal: 1000,
      status: "sent",
      approval_status: "sent",
    }],
    error: null,
  }),
  fetchMilestoneClaimsForProject: async () => ({
    data: [{ milestone_id: "deposit", status: "received", inv_ref: "INV-1" }],
    error: null,
  }),
  claimWriteContext: async () => ({ tenantId: "tenant-1", ownerId: "user-1" }),
}));

import JobBurndownScreen from "../screens/JobBurndownScreen";

const posts: Array<{ url: string; body: Record<string, unknown> }> = [];

function records(url: string) {
  if (url.includes("kind=labour")) {
    return {
      data: [{
        roles: [{
          id: "tradesman",
          name: "Tradesman",
          rate: 140,
          chargeType: "hourly",
          overtimeMultiplier: 2,
          isDefault: true,
        }],
      }],
    };
  }
  if (url.includes("kind=costs")) return { data: [] };
  if (url.includes("kind=schedules")) {
    return { data: [{ job_id: "EST-2611-0004", start_on: "2026-11-02", end_on: "2026-11-16" }] };
  }
  return { data: [] };
}

function renderJob() {
  render(
    <MemoryRouter initialEntries={["/jobs/EST-2611-0004/burndown"]}>
      <Routes>
        <Route element={<Outlet context={{ embedded: true, reference: "EST-2611-0004" }} />}>
          <Route path="/jobs/:jobKey/burndown" element={<JobBurndownScreen />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

function openWeek(start: string) {
  fireEvent.click(screen.getByRole("button", { name: `Show cost lines for ${start}` }));
}

describe("project report actions", () => {
  beforeEach(() => {
    localStorage.clear();
    posts.length = 0;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-04T12:00:00Z"));
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "POST") {
        posts.push({ url, body: JSON.parse(String(init.body)) });
        return { ok: true, json: async () => ({ data: { id: "saved-1" } }) };
      }
      return { ok: true, json: async () => records(url) };
    }));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("prices a timesheet at the normal rate, saves it, and draws it on the burndown", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderJob();
    expect(await screen.findByText(/latest quote/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add timesheet" }));
    const dialog = await screen.findByRole("dialog", { name: "Timesheet" });
    expect(dialog.parentElement).toHaveClass("es-cost-drawer");
    expect(dialog.parentElement?.parentElement).toBe(document.body);
    expect(dialog.parentElement).toHaveStyle({ position: "fixed", zIndex: "80" });

    await user.click(screen.getByRole("button", { name: "Save cost" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/Enter the hours/);
    expect(posts).toHaveLength(0);
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    expect(await screen.findByRole("option", { name: "Tradesman" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Timesheet hours"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Cost date"), { target: { value: "2026-11-03" } });
    fireEvent.change(screen.getByLabelText("Cost note"), { target: { value: "Verify timesheet" } });
    expect(screen.getByText(/Tradesman · \$280\.00$/)).toBeInTheDocument();
    expect(screen.getByRole("dialog")).not.toHaveTextContent(/ex GST/);
    expect(screen.queryByText(/\$560\.00/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save cost" }));
    expect(await screen.findByText("Timesheet saved. The burndown includes it.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(posts[0]).toMatchObject({
      url: "/api/beta/records?kind=costs",
      body: { job_ref: "EST-2611-0004", kind: "timesheet", spent_on: "2026-11-03", hours: 2, role_name: "Tradesman", amount: 280, note: "Verify timesheet" },
    });
    expect(await screen.findByRole("img", { name: "Budget burndown" })).toBeInTheDocument();
    openWeek("2026-11-02");
    expect(screen.getByText(/Verify timesheet/)).toBeInTheDocument();
    expect(screen.getAllByText(/\$280\.00 ex GST/).length).toBeGreaterThan(0);
  });

  it("saves a supplier invoice onto the burndown", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderJob();
    await screen.findByText(/latest quote/);
    await user.click(screen.getByRole("button", { name: "Add supplier invoice" }));
    expect(await screen.findByRole("dialog", { name: "Supplier invoice" })).toBeInTheDocument();
    expect(screen.getByLabelText("Supplier name")).toHaveValue("TLE");
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "125.50" } });
    fireEvent.change(screen.getByLabelText("Invoice reference"), { target: { value: "TLE-VERIFY" } });
    fireEvent.change(screen.getByLabelText("Cost date"), { target: { value: "2026-11-04" } });
    fireEvent.change(screen.getByLabelText("Cost note"), { target: { value: "Verify supplier invoice" } });
    await user.click(screen.getByRole("button", { name: "Save cost" }));
    expect(await screen.findByText("Supplier invoice saved. The burndown includes it.")).toBeInTheDocument();
    expect(posts[0].body).toMatchObject({ kind: "supplier", supplier: "TLE", reference: "TLE-VERIFY", amount: 125.5, note: "Verify supplier invoice" });
    expect(await screen.findByRole("img", { name: "Budget burndown" })).toBeInTheDocument();
    openWeek("2026-11-02");
    expect(screen.getAllByText(/Supplier invoice/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Verify supplier invoice/)).toBeInTheDocument();
    expect(screen.getByText(/TLE-VERIFY/)).toBeInTheDocument();
  });

  it("saves an other cost onto the burndown", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderJob();
    await screen.findByText(/latest quote/);
    await user.click(screen.getByRole("button", { name: "Add other cost" }));
    expect(await screen.findByRole("dialog", { name: "Other cost" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save cost" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/amount ex GST/);
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "80" } });
    fireEvent.change(screen.getByLabelText("Cost date"), { target: { value: "2026-11-05" } });
    fireEvent.change(screen.getByLabelText("Cost note"), { target: { value: "Verify other cost" } });
    await user.click(screen.getByRole("button", { name: "Save cost" }));
    expect(await screen.findByText("Other cost saved. The burndown includes it.")).toBeInTheDocument();
    expect(posts[0].body).toMatchObject({ kind: "other", amount: 80, note: "Verify other cost" });
    openWeek("2026-11-02");
    expect(screen.getByText(/Verify other cost/)).toBeInTheDocument();
  });

  it("switches GST, milestones, payment views, and exports", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    const downloads: string[] = [];
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function clickCapture(this: HTMLAnchorElement) {
      downloads.push(this.download || this.href);
    };
    renderJob();
    await screen.findByText(/latest quote/);

    await user.click(screen.getByRole("button", { name: "Show inc GST" }));
    expect(screen.getByRole("button", { name: "Show ex GST" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Amounts are now shown including GST.")).toBeInTheDocument();
    expect(screen.getAllByText(/inc GST/).length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "Show ex GST" }));
    expect(screen.getByRole("button", { name: "Show inc GST" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Milestones" }));
    expect(screen.getByRole("heading", { name: "Milestones" })).toBeInTheDocument();
    expect(screen.getByText(/Milestones are open/)).toBeInTheDocument();
    expect(screen.queryByText("No draft invoices yet.")).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Payment schedule", selected: true })).toBeInTheDocument();
    expect(screen.getByText("Deposit on signing")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Claim status" }));
    expect(screen.getByText("Total contract value")).toBeInTheDocument();
    expect(screen.getByText("Unclaimed remaining")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Deposit + splits" }));
    expect(screen.getByText(/deposit is credited against the contract/)).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Payment schedule" }));
    const claimButtons = screen.getAllByRole("button", { name: "Submit claim" });
    expect(claimButtons.length).toBeGreaterThan(0);
    await user.click(claimButtons[0]);
    expect(await screen.findByText(/Rough-in complete submitted/)).toBeInTheDocument();
    expect(posts.some(post => post.url.includes("kind=claims") && post.body.milestone_id === "rough-in" && post.body.status === "draft")).toBe(true);
    expect(screen.getByText(/Invoiced \(Draft\)/)).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /Burndown/ }));
    expect(await screen.findByRole("img", { name: "Budget burndown" })).toBeInTheDocument();
    openWeek("2026-11-09");
    expect(screen.getByText(/Rough-in complete · invoiced/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Export Excel" }));
    await waitFor(() => expect(downloads.some(item => item.endsWith("EST-2611-0004-ledger.xlsx"))).toBe(true));
    expect(screen.getByText("Ledger downloaded.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Export PDF" }));
    expect(print).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/print dialog/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Send to Finance" }));
    expect(downloads.some(item => item.startsWith("mailto:quotes@veshelectrical.com.au"))).toBe(true);
    expect(screen.getByText("Opening an email to quotes@veshelectrical.com.au.")).toBeInTheDocument();

    HTMLAnchorElement.prototype.click = click;
  });

  it("clears the form when the next cost is a different kind", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderJob();
    await screen.findByText(/latest quote/);
    await user.click(screen.getByRole("button", { name: "Add supplier invoice" }));
    fireEvent.change(screen.getByLabelText("Invoice reference"), { target: { value: "TLE-VERIFY" } });
    fireEvent.change(screen.getByLabelText("Cost note"), { target: { value: "Verify TLE invoice" } });
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "48" } });
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await user.click(screen.getByRole("button", { name: "Add other cost" }));
    expect(screen.getByLabelText("Amount")).toHaveValue("");
    expect(screen.getByLabelText("Cost note")).toHaveValue("");
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "15" } });
    fireEvent.change(screen.getByLabelText("Cost date"), { target: { value: "2026-11-05" } });
    fireEvent.change(screen.getByLabelText("Cost note"), { target: { value: "Verify other cost" } });
    await user.click(screen.getByRole("button", { name: "Save cost" }));
    expect(posts[0].body).toMatchObject({ kind: "other", amount: 15, supplier: null, reference: null, note: "Verify other cost" });
  });

  it("saves job dates onto the existing schedule", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderJob();
    await screen.findByDisplayValue("2026-11-02");
    fireEvent.change(screen.getByLabelText("Job end"), { target: { value: "2026-11-01" } });
    await user.click(screen.getByRole("button", { name: "Save dates" }));
    expect(screen.getByText("Choose a start date and an end date after it.")).toBeInTheDocument();
    expect(posts).toHaveLength(0);

    fireEvent.change(screen.getByLabelText("Job end"), { target: { value: "2026-12-14" } });
    await user.click(screen.getByRole("button", { name: "Save dates" }));
    expect(await screen.findByText("Dates saved.")).toBeInTheDocument();
    expect(posts[0]).toMatchObject({
      url: "/api/beta/records?kind=schedules",
      body: { job_id: "EST-2611-0004", start_on: "2026-11-02", end_on: "2026-12-14" },
    });
  });

  it.each([
    ["Add other cost", "Other cost", "Amount", "other"],
    ["Add supplier invoice", "Supplier invoice", "Amount", "supplier"],
    ["Add timesheet", "Timesheet", "Timesheet hours", "timesheet"],
  ] as const)("parses formatted, plain, empty, and invalid entry on %s", async (button, dialogName, field, kind) => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderJob();
    await screen.findByText(/latest quote/);
    const samples = [
      { typed: "$2,000 ex GST", plain: "2000", value: 2000 },
      { typed: "2000", plain: "2000", value: 2000 },
      { typed: "2,000.50", plain: "2000.50", value: 2000.5 },
      { typed: "$48", plain: "48", value: 48 },
      { typed: "", plain: "", value: null },
      { typed: "abc", plain: "abc", value: null },
      { typed: "0", plain: "0", value: null },
      { typed: "-5", plain: "-5", value: null },
    ];
    for (const sample of samples) {
      const before = posts.length;
      await user.click(screen.getByRole("button", { name: button }));
      const dialog = await screen.findByRole("dialog", { name: dialogName });
      if (kind === "timesheet") expect(await screen.findByRole("option", { name: "Tradesman" })).toBeInTheDocument();
      expect(dialog).not.toHaveTextContent(/ex GST/);
      if (kind !== "timesheet") expect(screen.queryByText("Amount ex GST")).not.toBeInTheDocument();
      fireEvent.change(screen.getByLabelText("Cost date"), { target: { value: "2026-12-09" } });
      fireEvent.change(screen.getByLabelText(field), { target: { value: sample.typed } });
      expect(screen.getByLabelText(field)).toHaveValue(sample.plain);
      if (kind === "other") fireEvent.change(screen.getByLabelText("Cost note"), { target: { value: "driveway lights" } });
      await user.click(screen.getByRole("button", { name: "Save cost" }));
      if (sample.value == null) {
        const alert = screen.getByRole("alert").textContent || "";
        expect(alert).toMatch(kind === "timesheet" ? /Enter the hours/ : /Enter an amount ex GST/);
        expect(posts).toHaveLength(before);
        expect(screen.getByRole("dialog")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Cancel" }));
        continue;
      }
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      const saved = posts[posts.length - 1].body;
      if (kind === "timesheet") {
        expect(saved).toMatchObject({ kind, hours: sample.value, amount: Math.round(sample.value * 140 * 100) / 100, spent_on: "2026-12-09" });
      } else {
        expect(saved).toMatchObject({ kind, amount: sample.value, spent_on: "2026-12-09" });
      }
    }
  });

  it("saves a pasted driveway-lights cost onto the week that contains 9 Dec 2026", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderJob();
    await screen.findByText(/latest quote/);
    await user.click(screen.getByRole("button", { name: "Add other cost" }));
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "$2,000 ex GST" } });
    expect(screen.getByLabelText("Amount")).toHaveValue("2000");
    fireEvent.change(screen.getByLabelText("Cost date"), { target: { value: "2026-12-09" } });
    fireEvent.change(screen.getByLabelText("Cost note"), { target: { value: "driveway lights" } });
    await user.click(screen.getByRole("button", { name: "Save cost" }));
    expect(await screen.findByText("Other cost saved. The burndown includes it.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(posts[0].body).toMatchObject({ kind: "other", amount: 2000, note: "driveway lights", spent_on: "2026-12-09" });
    openWeek("2026-12-07");
    expect(screen.getByText(/2026-12-09 · Other cost · driveway lights · \$2,000\.00 ex GST/)).toBeInTheDocument();
  });
});
