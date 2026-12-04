import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import JobFrame from "../components/desktop/JobFrame";
import LazyOutlet from "../components/LazyOutlet";
import RouteErrorBoundary from "../components/RouteErrorBoundary";
import { JobEstimateTab } from "../screens/JobSections";

vi.mock("../services/supabaseData", () => ({
  fetchScans: async () => ({
    data: [{
      id: "scan-4",
      estimate_ref: "EST-2611-0004",
      file_name: "05. 4 Sirius - Electrical Plans.pdf",
      client: "Client not set",
      detected_items: [{
        id: 10,
        symbol: "GPO",
        qty: 76,
        desc: "Double GPO",
        rateCode: "",
        conf: 0.85,
        x: 297,
        y: 329,
        unitPrice: 95,
        status: "confirmed",
      }],
    }],
    error: null,
  }),
  fetchEstimates: async () => ({
    data: [{
      id: "est-4",
      reference: "EST-2611-0004",
      ref: "EST-2611-0004",
      client: "Client not set",
      project_name: "4 Sirius",
      drawing_file: "05. 4 Sirius - Electrical Plans.pdf",
      margin_pct: 15,
      subtotal: 25480,
      value: 32232.2,
      status: "sent",
      approval_status: "sent_for_signature",
    }],
    error: null,
  }),
}));

vi.mock("../services/documentLabel", () => ({
  saveDocumentLabel: async () => undefined,
}));

function Boom() {
  throw new Error("Project view failed");
}

describe("opening a project", () => {
  it("shows EST-2611-0004 when the lazy route sits between the job frame and the estimate", async () => {
    render(
      <MemoryRouter initialEntries={["/jobs/EST-2611-0004/estimate"]}>
        <Routes>
          <Route path="/jobs/:jobKey" element={<JobFrame />}>
            <Route element={<LazyOutlet />}>
              <Route path="estimate" element={<JobEstimateTab />} />
            </Route>
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findAllByText(/EST-2611-0004/)).not.toHaveLength(0);
    expect(screen.getByRole("heading", { name: "Estimate" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows a readable message when a view crashes", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(
      <RouteErrorBoundary>
        <Boom />
      </RouteErrorBoundary>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("This page could not be opened");
    expect(screen.getByText("Project view failed")).toBeInTheDocument();
  });
});
