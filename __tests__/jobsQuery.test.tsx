import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const fetchScans = vi.hoisted(() => vi.fn());
const fetchEstimates = vi.hoisted(() => vi.fn());

vi.mock("../services/supabaseData", () => ({
  fetchScans: (...args: unknown[]) => fetchScans(...args),
  fetchEstimates: (...args: unknown[]) => fetchEstimates(...args),
}));

import JobsScreen from "../screens/JobsScreen";
import JobFrame from "../components/desktop/JobFrame";
import ReportsHome from "../screens/ReportsHome";

const scan = {
  id: "scan-1",
  file_name: "harbour-st.pdf",
  client: "Harbour St",
  estimate_ref: null,
  detected_items: [],
  started_at: "2026-11-18T00:00:00.000Z",
};

function jobs() {
  return render(
    <MemoryRouter>
      <JobsScreen />
    </MemoryRouter>,
  );
}

describe("project list query states", () => {
  beforeEach(() => {
    fetchScans.mockReset();
    fetchEstimates.mockReset();
  });

  it("shows a loading status instead of an empty project list", () => {
    fetchScans.mockReturnValue(new Promise(() => undefined));
    fetchEstimates.mockReturnValue(new Promise(() => undefined));
    jobs();
    expect(screen.getByRole("status")).toHaveTextContent("Loading projects…");
    expect(screen.queryByText("No projects in this filter.")).not.toBeInTheDocument();
    expect(screen.queryByText(/^0 projects/)).not.toBeInTheDocument();
  });

  it("shows an alert and retry instead of an empty filter when the list fails", async () => {
    const user = userEvent.setup();
    fetchScans
      .mockResolvedValueOnce({ data: null, error: { message: "column updated_at does not exist" } })
      .mockResolvedValueOnce({ data: [scan], error: null });
    fetchEstimates.mockResolvedValue({ data: [], error: null });

    jobs();

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load projects.");
    expect(screen.queryByText("No projects in this filter.")).not.toBeInTheDocument();
    expect(screen.queryByText(/updated_at/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "All" })).toHaveStyle({ minHeight: "44px" });

    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("link", { name: "Open harbour-st" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps a loaded scan visible when the estimate query fails, without the raw error", async () => {
    fetchScans.mockResolvedValue({ data: [scan], error: null });
    fetchEstimates.mockResolvedValue({ data: null, error: { message: "service_role sk_live_secret" } });
    jobs();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load projects.");
    expect(screen.getByRole("link", { name: "Open harbour-st" })).toBeInTheDocument();
    expect(screen.queryByText(/sk_live_secret/)).not.toBeInTheDocument();
    expect(screen.queryByText("No projects in this filter.")).not.toBeInTheDocument();
  });

  it("says the filter is empty only after both lists succeed", async () => {
    fetchScans.mockResolvedValue({ data: [], error: null });
    fetchEstimates.mockResolvedValue({ data: [], error: null });
    jobs();
    expect(await screen.findByText("No projects in this filter.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });
});

describe("job detail and reports query states", () => {
  beforeEach(() => {
    fetchScans.mockReset();
    fetchEstimates.mockReset();
  });

  it("does not invent an untitled job when the detail query fails", async () => {
    fetchScans.mockResolvedValue({ data: null, error: { message: "relation scans does not exist" } });
    fetchEstimates.mockResolvedValue({ data: null, error: { message: "relation estimates does not exist" } });
    render(
      <MemoryRouter initialEntries={["/jobs/EST-2612-0007"]}>
        <Routes>
          <Route path="/jobs/:jobKey" element={<JobFrame />}>
            <Route index element={<p>Job body</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the job.");
    expect(screen.queryByText("Untitled plan")).not.toBeInTheDocument();
    expect(screen.queryByText("Job body")).not.toBeInTheDocument();
    expect(screen.queryByText(/does not exist/)).not.toBeInTheDocument();
  });

  it("says the job is missing only after a successful empty read", async () => {
    fetchScans.mockResolvedValue({ data: [], error: null });
    fetchEstimates.mockResolvedValue({ data: [], error: null });
    render(
      <MemoryRouter initialEntries={["/jobs/missing"]}>
        <Routes>
          <Route path="/jobs/:jobKey" element={<JobFrame />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText("This job is not in the saved list.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText("Untitled plan")).not.toBeInTheDocument();
  });

  it("does not call a failed reports list an empty job list", async () => {
    fetchScans.mockResolvedValue({ data: [], error: null });
    fetchEstimates.mockResolvedValue({ data: null, error: { message: "timeout" } });
    render(
      <MemoryRouter>
        <ReportsHome />
      </MemoryRouter>,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load reports.");
    expect(screen.queryByText("No jobs yet. A scan becomes a job.")).not.toBeInTheDocument();
  });
});
